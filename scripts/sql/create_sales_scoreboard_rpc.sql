-- =============================================================================
-- Scoreboard de vendas: mês atual vs mês anterior (gamificação)
--
-- Cria:
--   1. orders.v_paid_sales           — view base de vendas pagas
--   2. orders.get_sales_scoreboard() — RPC que retorna um jsonb único com
--      tudo que o dashboard precisa em uma chamada
--
-- Filtro de "venda paga" idêntico ao get_sales_dashboard:
--   payment_status = 'paid' AND processed_at IS NOT NULL AND status <> 'cancelled'
-- Diferença: a venda é atribuída à data do PAGAMENTO (paid_at), com fallback
-- em created_at — mais correto para métricas de faturamento mensal.
-- =============================================================================

create or replace view orders.v_paid_sales as
select
  so.id as sale_order_id,
  so.client_id,
  coalesce(p.paid_at, so.created_at) as sold_at,
  coalesce(p.paid_at, so.created_at)::date as sale_date,
  so.total_amount,
  so.subtotal,
  so.shipping_value,
  so.payment_fee_value,
  p.payment_type,
  p.insurance_value
from orders.sale_orders so
join orders.abacatepay_payments p
  on p.sale_order_id = so.id
where p.payment_status = 'paid'
  and p.processed_at is not null
  and so.status <> 'cancelled';

create or replace function orders.get_sales_scoreboard(
  p_reference_date date default current_date
)
returns jsonb
language plpgsql
security definer
set search_path to 'orders', 'public'
as $function$
declare
  v_cur_start   date;
  v_next_start  date;
  v_prev_start  date;
  v_prev_end    date;
  v_day         int;
  v_days_in_month int;
  v_prev_same_day_end date;

  v_current jsonb;
  v_previous jsonb;
  v_prev_same_day jsonb;
  v_records jsonb;
  v_daily_current jsonb;
  v_daily_previous jsonb;
  v_top_products jsonb;
  v_top_clients jsonb;
  v_streak int;
  v_streak_anchor date;

  v_cur_revenue numeric;
  v_prev_revenue numeric;
  v_prev_sd_revenue numeric;
  v_cur_orders int;
  v_prev_sd_orders int;
begin
  -- null explícito vindo do backend também cai no dia atual
  p_reference_date := coalesce(p_reference_date, current_date);

  v_cur_start   := date_trunc('month', p_reference_date)::date;
  v_next_start  := (date_trunc('month', p_reference_date) + interval '1 month')::date;
  v_prev_start  := (date_trunc('month', p_reference_date) - interval '1 month')::date;
  v_prev_end    := v_cur_start - 1;
  v_day         := extract(day from p_reference_date)::int;
  v_days_in_month := extract(day from (v_next_start - 1))::int;
  -- mesmo dia do mês anterior (limitado ao último dia dele, p/ meses mais curtos)
  v_prev_same_day_end := least(v_prev_start + (v_day - 1), v_prev_end);

  -- ── agregado do mês corrente ──────────────────────────────────────────────
  select
    jsonb_build_object(
      'revenue', coalesce(sum(ps.total_amount), 0),
      'orders', count(*),
      'avg_ticket', coalesce(round(avg(ps.total_amount), 2), 0),
      'units', coalesce(sum(su.units), 0),
      'unique_clients', count(distinct ps.client_id),
      'new_clients', count(distinct ps.client_id) filter (where fp.first_date >= v_cur_start),
      'shipping_total', coalesce(sum(ps.shipping_value), 0),
      'insurance_total', coalesce(sum(ps.insurance_value), 0),
      'pix_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'pix'), 0),
      'card_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'credit_card'), 0)
    ),
    coalesce(sum(ps.total_amount), 0),
    count(*)
  into v_current, v_cur_revenue, v_cur_orders
  from orders.v_paid_sales ps
  left join (
    select sale_order_id, sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) su on su.sale_order_id = ps.sale_order_id
  left join (
    select client_id, min(sale_date) as first_date
    from orders.v_paid_sales
    group by client_id
  ) fp on fp.client_id = ps.client_id
  where ps.sale_date >= v_cur_start and ps.sale_date < v_next_start;

  -- ── agregado do mês anterior (fechado) ────────────────────────────────────
  select
    jsonb_build_object(
      'revenue', coalesce(sum(ps.total_amount), 0),
      'orders', count(*),
      'avg_ticket', coalesce(round(avg(ps.total_amount), 2), 0),
      'units', coalesce(sum(su.units), 0),
      'unique_clients', count(distinct ps.client_id),
      'new_clients', count(distinct ps.client_id) filter (where fp.first_date >= v_prev_start),
      'shipping_total', coalesce(sum(ps.shipping_value), 0),
      'insurance_total', coalesce(sum(ps.insurance_value), 0),
      'pix_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'pix'), 0),
      'card_revenue', coalesce(sum(ps.total_amount) filter (where ps.payment_type = 'credit_card'), 0)
    ),
    coalesce(sum(ps.total_amount), 0)
  into v_previous, v_prev_revenue
  from orders.v_paid_sales ps
  left join (
    select sale_order_id, sum(quantity) as units
    from orders.sale_order_items
    group by sale_order_id
  ) su on su.sale_order_id = ps.sale_order_id
  left join (
    select client_id, min(sale_date) as first_date
    from orders.v_paid_sales
    group by client_id
  ) fp on fp.client_id = ps.client_id
  where ps.sale_date >= v_prev_start and ps.sale_date <= v_prev_end;

  -- ── mês anterior até o "mesmo dia" (comparação justa) ────────────────────
  select
    jsonb_build_object(
      'revenue', coalesce(sum(total_amount), 0),
      'orders', count(*)
    ),
    coalesce(sum(total_amount), 0),
    count(*)
  into v_prev_same_day, v_prev_sd_revenue, v_prev_sd_orders
  from orders.v_paid_sales
  where sale_date >= v_prev_start and sale_date <= v_prev_same_day_end;

  -- ── recordes históricos ───────────────────────────────────────────────────
  select jsonb_build_object(
    'best_day', (
      select jsonb_build_object('date', sale_date, 'revenue', sum(total_amount), 'orders', count(*))
      from orders.v_paid_sales
      group by sale_date
      order by sum(total_amount) desc
      limit 1
    ),
    'best_month', (
      select jsonb_build_object(
        'month', to_char(date_trunc('month', sale_date), 'YYYY-MM'),
        'revenue', sum(total_amount),
        'orders', count(*)
      )
      from orders.v_paid_sales
      group by date_trunc('month', sale_date)
      order by sum(total_amount) desc
      limit 1
    ),
    'largest_order', (
      select jsonb_build_object(
        'sale_order_id', ps.sale_order_id,
        'client_name', c.full_name,
        'revenue', ps.total_amount,
        'date', ps.sale_date
      )
      from orders.v_paid_sales ps
      join contacts.clients c on c.id = ps.client_id
      order by ps.total_amount desc
      limit 1
    )
  ) into v_records;

  -- ── streak: dias consecutivos com pelo menos 1 venda ─────────────────────
  -- ancora em hoje se já vendeu hoje; senão em ontem (streak "em risco")
  select case
    when exists (select 1 from orders.v_paid_sales where sale_date = p_reference_date) then p_reference_date
    else p_reference_date - 1
  end into v_streak_anchor;

  select count(*) into v_streak
  from (
    select sale_date, row_number() over (order by sale_date desc) as rn
    from (
      select distinct sale_date
      from orders.v_paid_sales
      where sale_date <= v_streak_anchor
    ) d
  ) t
  where t.sale_date = v_streak_anchor - (t.rn - 1)::int;

  -- ── série diária do mês corrente (até a data de referência, com acumulado) ─
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', x.day_num,
    'date', x.d,
    'revenue', x.revenue,
    'orders', x.orders,
    'cumulative_revenue', x.cumulative_revenue
  ) order by x.d), '[]'::jsonb)
  into v_daily_current
  from (
    select
      extract(day from gs.d)::int as day_num,
      gs.d,
      coalesce(s.revenue, 0) as revenue,
      coalesce(s.orders, 0) as orders,
      sum(coalesce(s.revenue, 0)) over (order by gs.d) as cumulative_revenue
    from (
      select generate_series(v_cur_start, least(p_reference_date, v_next_start - 1), '1 day')::date as d
    ) gs
    left join (
      select sale_date, sum(total_amount) as revenue, count(*) as orders
      from orders.v_paid_sales
      where sale_date >= v_cur_start and sale_date < v_next_start
      group by sale_date
    ) s on s.sale_date = gs.d
  ) x;

  -- ── série diária do mês anterior (mês inteiro, com acumulado) ─────────────
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', x.day_num,
    'date', x.d,
    'revenue', x.revenue,
    'orders', x.orders,
    'cumulative_revenue', x.cumulative_revenue
  ) order by x.d), '[]'::jsonb)
  into v_daily_previous
  from (
    select
      extract(day from gs.d)::int as day_num,
      gs.d,
      coalesce(s.revenue, 0) as revenue,
      coalesce(s.orders, 0) as orders,
      sum(coalesce(s.revenue, 0)) over (order by gs.d) as cumulative_revenue
    from (
      select generate_series(v_prev_start, v_prev_end, '1 day')::date as d
    ) gs
    left join (
      select sale_date, sum(total_amount) as revenue, count(*) as orders
      from orders.v_paid_sales
      where sale_date >= v_prev_start and sale_date <= v_prev_end
      group by sale_date
    ) s on s.sale_date = gs.d
  ) x;

  -- ── top produtos do mês corrente ──────────────────────────────────────────
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_id', x.product_id,
    'name', x.name,
    'brand', x.brand,
    'image_url', x.image_url,
    'units', x.units,
    'revenue', x.revenue
  ) order by x.revenue desc), '[]'::jsonb)
  into v_top_products
  from (
    select
      pr.id as product_id,
      coalesce(pr.public_name, pr.short_name, pr.name) as name,
      b.name as brand,
      pr.image_url,
      sum(soi.quantity) as units,
      sum(soi.total_amount) as revenue
    from orders.v_paid_sales ps
    join orders.sale_order_items soi on soi.sale_order_id = ps.sale_order_id
    join catalog.products pr on pr.id = soi.product_id
    left join catalog.brands b on b.id = pr.brand_id
    where ps.sale_date >= v_cur_start and ps.sale_date < v_next_start
    group by pr.id, coalesce(pr.public_name, pr.short_name, pr.name), b.name, pr.image_url
    order by sum(soi.total_amount) desc
    limit 5
  ) x;

  -- ── top clientes do mês corrente ──────────────────────────────────────────
  select coalesce(jsonb_agg(jsonb_build_object(
    'client_id', x.client_id,
    'client_name', x.full_name,
    'orders', x.orders,
    'revenue', x.revenue
  ) order by x.revenue desc), '[]'::jsonb)
  into v_top_clients
  from (
    select
      ps.client_id,
      c.full_name,
      count(*) as orders,
      sum(ps.total_amount) as revenue
    from orders.v_paid_sales ps
    join contacts.clients c on c.id = ps.client_id
    where ps.sale_date >= v_cur_start and ps.sale_date < v_next_start
    group by ps.client_id, c.full_name
    order by sum(ps.total_amount) desc
    limit 5
  ) x;

  -- ── montagem final ────────────────────────────────────────────────────────
  return jsonb_build_object(
    'reference', jsonb_build_object(
      'date', p_reference_date,
      'day_of_month', v_day,
      'days_in_month', v_days_in_month,
      'days_remaining', v_days_in_month - v_day,
      'current_month', to_char(v_cur_start, 'YYYY-MM'),
      'previous_month', to_char(v_prev_start, 'YYYY-MM')
    ),
    'current_month', v_current,
    'previous_month', v_previous,
    'previous_month_same_day', v_prev_same_day,
    'comparison', jsonb_build_object(
      -- comparação justa: mês atual vs mês anterior ATÉ O MESMO DIA
      'same_day_revenue_change_pct',
        case when v_prev_sd_revenue > 0
          then round((v_cur_revenue - v_prev_sd_revenue) / v_prev_sd_revenue * 100, 1)
          else null end,
      'same_day_orders_change_pct',
        case when v_prev_sd_orders > 0
          then round((v_cur_orders - v_prev_sd_orders)::numeric / v_prev_sd_orders * 100, 1)
          else null end,
      -- comparação contra o mês anterior fechado
      'full_month_revenue_change_pct',
        case when v_prev_revenue > 0
          then round((v_cur_revenue - v_prev_revenue) / v_prev_revenue * 100, 1)
          else null end,
      -- quanto falta pra bater o mês anterior (<= 0 significa que já bateu)
      'gap_to_beat_previous_month', round(v_prev_revenue - v_cur_revenue, 2),
      'previous_month_beaten', v_cur_revenue > v_prev_revenue and v_prev_revenue > 0,
      -- percentual do mês anterior já alcançado
      'pct_of_previous_month',
        case when v_prev_revenue > 0
          then round(v_cur_revenue / v_prev_revenue * 100, 1)
          else null end
    ),
    'projection', jsonb_build_object(
      -- ritmo atual projetado até o fim do mês
      'run_rate_revenue', case when v_day > 0
        then round(v_cur_revenue / v_day * v_days_in_month, 2)
        else 0 end,
      'daily_pace_needed_to_beat_previous', case
        when v_days_in_month - v_day > 0 and v_prev_revenue > v_cur_revenue
          then round((v_prev_revenue - v_cur_revenue) / (v_days_in_month - v_day), 2)
        else 0 end
    ),
    'monthly_goal', jsonb_build_object(
      -- meta automática: repetir (ou superar) o faturamento do mês passado
      'id', null,
      'notes', null,
      'goal_month', v_cur_start,
      'orders_goal', null,
      'revenue_goal', round(v_prev_revenue, 2),
      'gap_to_goal', case
        when v_prev_revenue > 0 then round(v_prev_revenue - v_cur_revenue, 2)
        else 0 end,
      'goal_beaten', v_cur_revenue > v_prev_revenue and v_prev_revenue > 0,
      'progress_revenue_pct', case
        when v_prev_revenue > 0 then round(v_cur_revenue / v_prev_revenue * 100, 1)
        else null end,
      'daily_pace_needed_to_goal', case
        when v_days_in_month - v_day > 0 and v_prev_revenue > v_cur_revenue
          then round((v_prev_revenue - v_cur_revenue) / (v_days_in_month - v_day), 2)
        else 0 end
    ),
    'records', v_records,
    'streak_days', coalesce(v_streak, 0),
    'daily_series', jsonb_build_object(
      'current', v_daily_current,
      'previous', v_daily_previous
    ),
    'top_products', v_top_products,
    'top_clients', v_top_clients
  );
end;
$function$;
