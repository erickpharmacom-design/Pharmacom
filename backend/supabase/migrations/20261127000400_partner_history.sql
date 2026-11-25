-- Ficha do parceiro: histórico mês a mês (um ciclo por linha). Acordos repetidos do mesmo período
-- (de antes do ciclo mensal) viram uma linha só, para a venda não contar duas vezes. Vendas com a
-- mesma base do "Resultado por parceiro": uma atribuição por pedido, só venda paga, CMV do item.
create or replace function contacts.get_partner_history(p_partner_id text)
returns table (
  starts_at date,
  ends_at date,
  total_amount numeric,
  paid_products numeric,
  paid_cash numeric,
  last_paid_on date,
  is_current boolean,
  sales_amount numeric,
  sales_count bigint,
  sales_cmv numeric,
  new_clients bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with cycles as (
    select coalesce(pa.starts_at, pa.ends_at) as s,
           pa.ends_at as e,
           sum(pa.total_amount) as total,
           sum(coalesce(paid.products, 0)) as products,
           sum(coalesce(paid.cash, 0)) as cash,
           max(paid.last_on) as last_on,
           bool_or(pa.status = 'active') as active
      from contacts.partner_agreements pa
      left join lateral (
        select sum(pp.amount) filter (where pp.payment_type = 'product') as products,
               sum(pp.amount) filter (where pp.payment_type = 'cash') as cash,
               max((pp.created_at at time zone 'America/Sao_Paulo')::date) as last_on
          from contacts.partner_payments pp
         where pp.agreement_id = pa.id
           and pp.status = 'completed'
      ) paid on true
     where pa.partner_id = nullif(btrim(p_partner_id), '')::bigint
       and pa.status <> 'cancelled'
       and pa.ends_at is not null
       and pa.total_amount > 0
     group by 1, 2
  ),
  first_sale as (
    select distinct on (ps.client_id) ps.client_id, ps.sale_order_id
      from orders.v_paid_sales ps
     order by ps.client_id, ps.sold_at, ps.sale_order_id
  )
  select c.s,
         c.e,
         c.total,
         c.products,
         c.cash,
         c.last_on,
         c.active or c.e >= (now() at time zone 'America/Sao_Paulo')::date and c.s <= (now() at time zone 'America/Sao_Paulo')::date,
         coalesce(sales.amount, 0),
         coalesce(sales.cnt, 0),
         round(coalesce(sales.cmv, 0), 2),
         coalesce(sales.new_clients, 0)
    from cycles c
    left join lateral (
      select sum(x.sale_amount) as amount,
             count(*) as cnt,
             sum(coalesce(cm.cmv, 0)) as cmv,
             count(distinct x.client_id) filter (where fs.sale_order_id = x.sale_order_id) as new_clients
        from (
          select distinct on (asa.sale_order_id) asa.sale_order_id, asa.athlete_id, asa.client_id, asa.sale_amount
            from contacts.athlete_sale_attributions asa
            join orders.v_paid_sales vps on vps.sale_order_id = asa.sale_order_id
           where asa.sold_at::date between c.s and c.e
           order by asa.sale_order_id, asa.created_at desc
        ) x
        left join lateral (
          select sum(coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0))) as cmv
            from orders.sale_order_items soi
            left join catalog.products pr on pr.id = soi.product_id
           where soi.sale_order_id = x.sale_order_id
        ) cm on true
        left join first_sale fs on fs.client_id = x.client_id
       where x.athlete_id = nullif(btrim(p_partner_id), '')::bigint
    ) sales on true
   order by c.e desc, c.s desc;
$$;
