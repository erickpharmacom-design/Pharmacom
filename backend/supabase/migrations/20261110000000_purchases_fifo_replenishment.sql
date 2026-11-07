-- Pacote 4 do financeiro (docs/financeiro/regras-de-negocio.md):
--   compras em dólar ou real com freteiro e rateio do frete (RN-50 a RN-57),
--   custo das mercadorias por camadas PEPS gravado no item vendido (RN-60 a RN-66),
--   parâmetros de reposição, em trânsito e valor do estoque (RN-105 a RN-108).
-- Nada aqui altera as funções de venda: as camadas são aplicadas por um gatilho em
-- inventory.stock_movements, que nunca derruba a movimentação (erro vai para cost_layer_errors).

-- ── Fornecedor: tipo e prazo de entrega (RN-53, RN-56) ─────────────────────────
alter table contacts.suppliers
  add column if not exists supplier_kind text not null default 'supplier'
    check (supplier_kind in ('supplier', 'freight')),
  add column if not exists lead_time_days integer
    check (lead_time_days is null or lead_time_days between 0 and 365);

-- ── Compra: moeda, cotação, freteiro, pagamento e recebimento ──────────────────
-- status: draft = rascunho; confirmed = paga (em trânsito até receber tudo); received; cancelled.
alter table orders.purchase_orders
  add column if not exists currency text not null default 'BRL' check (currency in ('BRL', 'USD')),
  add column if not exists exchange_rate numeric(12, 4) check (exchange_rate is null or exchange_rate > 0),
  add column if not exists exchange_rate_source text check (exchange_rate_source in ('ptax', 'manual')),
  add column if not exists freight_supplier_id bigint references contacts.suppliers (id),
  add column if not exists freight_mode text check (freight_mode in ('percent', 'fixed')),
  add column if not exists freight_value numeric(14, 4) check (freight_value is null or freight_value >= 0),
  add column if not exists expected_delivery date,
  add column if not exists paid_on date,
  add column if not exists payment_account_id bigint references finance.accounts (id),
  add column if not exists received_on date,
  add column if not exists created_by uuid references sessions_hub.users (id) on delete set null,
  add column if not exists updated_by uuid references sessions_hub.users (id) on delete set null;

alter table orders.purchase_orders
  add constraint purchase_orders_usd_rate check (currency = 'BRL' or exchange_rate is not null);

-- unit_cost (já existia) = custo unitário final em reais, arredondado; final_unit_cost com 4 casas.
alter table orders.purchase_order_items
  add column if not exists unit_price numeric(14, 4) check (unit_price is null or unit_price >= 0),
  add column if not exists freight_share numeric(14, 4) not null default 0,
  add column if not exists final_unit_cost numeric(14, 4),
  add column if not exists received_quantity numeric(14, 3) not null default 0 check (received_quantity >= 0);

create index if not exists purchase_order_items_order_idx on orders.purchase_order_items (purchase_order_id);
create index if not exists purchase_orders_status_idx on orders.purchase_orders (status, order_date desc);

-- Pagamento da compra vira despesa paga na categoria Compra de estoque (RN-50, RN-53).
alter table finance.expenses
  add column if not exists purchase_order_id bigint references orders.purchase_orders (id);
create index if not exists finance_expenses_purchase_idx on finance.expenses (purchase_order_id) where purchase_order_id is not null;

-- ── Custo por camadas (PEPS) ──────────────────────────────────────────────────
create table if not exists inventory.cost_layers (
  id bigint generated always as identity primary key,
  product_id bigint not null references catalog.products (id),
  source text not null check (source in ('opening', 'purchase', 'return', 'adjustment')),
  stock_movement_id bigint references inventory.stock_movements (id) on delete set null,
  purchase_order_item_id bigint references orders.purchase_order_items (id) on delete set null,
  layer_date timestamptz not null,
  quantity numeric(14, 3) not null check (quantity > 0),
  remaining numeric(14, 3) not null check (remaining >= 0 and remaining <= quantity),
  unit_cost numeric(14, 4) not null check (unit_cost >= 0),
  created_at timestamptz not null default now()
);
create index if not exists cost_layers_open_idx on inventory.cost_layers (product_id, layer_date, id) where remaining > 0;
create index if not exists cost_layers_product_idx on inventory.cost_layers (product_id);

-- Quanto cada saída consumiu de cada camada. quantity < 0 = devolução para a camada (RN-64).
-- layer_id nulo = saída sem camada, a custo do cadastro (RN-65).
create table if not exists inventory.cost_consumptions (
  id bigint generated always as identity primary key,
  stock_movement_id bigint not null references inventory.stock_movements (id) on delete cascade,
  layer_id bigint references inventory.cost_layers (id),
  product_id bigint not null references catalog.products (id),
  quantity numeric(14, 3) not null check (quantity <> 0),
  unit_cost numeric(14, 4) not null check (unit_cost >= 0),
  is_fallback boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists cost_consumptions_movement_idx on inventory.cost_consumptions (stock_movement_id);
create index if not exists cost_consumptions_layer_idx on inventory.cost_consumptions (layer_id);

create table if not exists inventory.cost_layer_errors (
  id bigint generated always as identity primary key,
  stock_movement_id bigint,
  message text not null,
  created_at timestamptz not null default now()
);

-- Custo gravado no item vendido (RN-62). cmv_flagged = parte saiu sem camada (RN-65).
alter table orders.sale_order_items
  add column if not exists cmv_cost numeric(14, 2),
  add column if not exists cmv_flagged boolean not null default false;

-- Vendas que já existem mantêm o custo atual do cadastro (RN-62): o CMV delas não muda.
update orders.sale_order_items soi
   set cmv_cost = round(soi.quantity * coalesce(p.cost_price, 0), 2)
  from catalog.products p
 where p.id = soi.product_id and soi.cmv_cost is null;

-- Camada de abertura com o estoque atual e o custo do cadastro (RN-63).
insert into inventory.cost_layers (product_id, source, layer_date, quantity, remaining, unit_cost)
select sb.product_id, 'opening', timestamptz '2000-01-01 00:00:00+00', sb.quantity, sb.quantity, coalesce(p.cost_price, 0)
  from inventory.stock_balances sb
  join catalog.products p on p.id = sb.product_id
 where sb.quantity > 0
   and not exists (select 1 from inventory.cost_layers cl where cl.product_id = sb.product_id);

-- Custo do item = soma do que as saídas da venda consumiram, repartida entre os itens do produto.
create or replace function inventory.record_sale_item_cost(p_sale_order_id bigint, p_product_id bigint)
returns void
language sql
security definer
set search_path to 'inventory', 'orders', 'public'
as $$
  with consumed as (
    select sum(c.quantity * c.unit_cost) as cost, bool_or(c.is_fallback) as flagged
      from inventory.cost_consumptions c
      join inventory.stock_movements sm on sm.id = c.stock_movement_id
     where sm.reference_type = 'sale_order'
       and sm.reference_id = p_sale_order_id
       and sm.product_id = p_product_id
  ), items as (
    select soi.id, soi.quantity, sum(soi.quantity) over () as total
      from orders.sale_order_items soi
     where soi.sale_order_id = p_sale_order_id and soi.product_id = p_product_id
  )
  update orders.sale_order_items soi
     set cmv_cost = round(coalesce(consumed.cost, 0) * items.quantity / nullif(items.total, 0), 2),
         cmv_flagged = coalesce(consumed.flagged, false)
    from consumed, items
   where soi.id = items.id;
$$;

create or replace function inventory.apply_cost_layers(m inventory.stock_movements)
returns void
language plpgsql
security definer
set search_path to 'inventory', 'public'
as $$
declare
  v_need numeric;
  v_take numeric;
  v_layer record;
  v_cost numeric;
  v_back record;
begin
  if m.quantity < 0 then
    -- Saída: consome a camada mais antiga primeiro (RN-61).
    v_need := -m.quantity;
    for v_layer in
      select id, remaining, unit_cost
        from inventory.cost_layers
       where product_id = m.product_id and remaining > 0
       order by layer_date, id
         for update
    loop
      exit when v_need <= 0;
      v_take := least(v_need, v_layer.remaining);
      update inventory.cost_layers set remaining = remaining - v_take where id = v_layer.id;
      insert into inventory.cost_consumptions (stock_movement_id, layer_id, product_id, quantity, unit_cost)
      values (m.id, v_layer.id, m.product_id, v_take, v_layer.unit_cost);
      v_need := v_need - v_take;
    end loop;
    if v_need > 0 then
      -- Sem camada (estoque negativo): custo do cadastro, sinalizado (RN-65).
      select coalesce(cost_price, 0) into v_cost from catalog.products where id = m.product_id;
      insert into inventory.cost_consumptions (stock_movement_id, layer_id, product_id, quantity, unit_cost, is_fallback)
      values (m.id, null, m.product_id, v_need, coalesce(v_cost, 0), true);
    end if;
    if m.reference_type = 'sale_order' and m.reference_id is not null then
      perform inventory.record_sale_item_cost(m.reference_id, m.product_id);
    end if;
    return;
  end if;

  if m.reference_type = 'sale_order_cancel' and m.reference_id is not null then
    -- Devolução: volta para as camadas de onde saiu, da última consumida para a primeira (RN-64).
    v_need := m.quantity;
    for v_back in
      select c.layer_id, sum(c.quantity) as open_qty, max(c.unit_cost) as unit_cost, max(c.id) as last_id
        from inventory.cost_consumptions c
        join inventory.stock_movements sm on sm.id = c.stock_movement_id
       where c.product_id = m.product_id
         and c.layer_id is not null
         and ((sm.reference_type = 'sale_order' and sm.reference_id = m.reference_id)
              or (sm.reference_type = 'sale_order_cancel' and sm.reference_id = m.reference_id))
       group by c.layer_id
      having sum(c.quantity) > 0
       order by max(c.id) desc
    loop
      exit when v_need <= 0;
      v_take := least(v_need, v_back.open_qty);
      update inventory.cost_layers set remaining = remaining + v_take where id = v_back.layer_id;
      insert into inventory.cost_consumptions (stock_movement_id, layer_id, product_id, quantity, unit_cost)
      values (m.id, v_back.layer_id, m.product_id, -v_take, v_back.unit_cost);
      v_need := v_need - v_take;
    end loop;
    if v_need > 0 then
      select coalesce(cost_price, 0) into v_cost from catalog.products where id = m.product_id;
      insert into inventory.cost_layers (product_id, source, stock_movement_id, layer_date, quantity, remaining, unit_cost)
      values (m.product_id, 'return', m.id, m.moved_at, v_need, v_need, coalesce(v_cost, 0));
    end if;
    return;
  end if;

  -- Entrada: compra recebida (custo final da compra, RN-55) ou ajuste (custo informado ou do cadastro).
  if m.reference_type = 'purchase_order_item' and m.reference_id is not null then
    select final_unit_cost into v_cost from orders.purchase_order_items where id = m.reference_id;
  end if;
  if v_cost is null then
    v_cost := m.unit_cost;
  end if;
  if v_cost is null then
    select coalesce(cost_price, 0) into v_cost from catalog.products where id = m.product_id;
  end if;
  insert into inventory.cost_layers (product_id, source, stock_movement_id, purchase_order_item_id, layer_date, quantity, remaining, unit_cost)
  values (
    m.product_id,
    case when m.reference_type = 'purchase_order_item' then 'purchase' else 'adjustment' end,
    m.id,
    case when m.reference_type = 'purchase_order_item' then m.reference_id end,
    m.moved_at,
    m.quantity,
    m.quantity,
    coalesce(v_cost, 0)
  );
end;
$$;

create or replace function inventory.trg_apply_cost_layers()
returns trigger
language plpgsql
security definer
set search_path to 'inventory', 'public'
as $$
begin
  begin
    perform inventory.apply_cost_layers(new);
  exception when others then
    -- Nunca derruba a venda ou o ajuste: registra para conferência.
    insert into inventory.cost_layer_errors (stock_movement_id, message) values (new.id, sqlerrm);
  end;
  return null;
end;
$$;

drop trigger if exists apply_cost_layers on inventory.stock_movements;
create trigger apply_cost_layers
  after insert on inventory.stock_movements
  for each row execute function inventory.trg_apply_cost_layers();

-- ── Reposição: parâmetros por produto (RN-107) ─────────────────────────────────
create table if not exists inventory.product_stock_params (
  product_id bigint primary key references catalog.products (id) on delete cascade,
  safety_stock numeric(14, 3) check (safety_stock is null or safety_stock >= 0),
  coverage_days integer check (coverage_days is null or coverage_days between 1 and 365),
  min_order numeric(14, 3) check (min_order is null or min_order > 0),
  order_multiple numeric(14, 3) check (order_multiple is null or order_multiple > 0),
  updated_by uuid references sessions_hub.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
