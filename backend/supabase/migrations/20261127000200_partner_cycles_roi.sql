-- Permutas do período com o retorno de cada ciclo: vendas pagas atribuídas ao parceiro entre o
-- início e o vencimento do ciclo, e o CMV delas. Mesma base do "Resultado por parceiro" do Início
-- (dashboard/analytics.ts): uma atribuição por pedido, só venda paga, CMV do item ou custo cadastrado.
drop function if exists contacts.get_partner_cycles_by_period(date, date);

create function contacts.get_partner_cycles_by_period(p_start date, p_end date)
returns table (
  agreement_id bigint,
  partner_id bigint,
  partner_name text,
  profile_type text,
  is_active boolean,
  starts_at date,
  ends_at date,
  total_amount numeric,
  paid_products numeric,
  paid_cash numeric,
  last_paid_on date,
  sales_amount numeric,
  sales_count bigint,
  sales_cmv numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select pa.id,
         a.id,
         a.name,
         a.profile_type::text,
         a.is_active,
         pa.starts_at,
         pa.ends_at,
         pa.total_amount,
         coalesce(paid.products, 0),
         coalesce(paid.cash, 0),
         paid.last_on,
         coalesce(sales.amount, 0),
         coalesce(sales.cnt, 0),
         round(coalesce(sales.cmv, 0), 2)
    from contacts.partner_agreements pa
    join contacts.athletes a on a.id = pa.partner_id
    left join lateral (
      select sum(pp.amount) filter (where pp.payment_type = 'product') as products,
             sum(pp.amount) filter (where pp.payment_type = 'cash') as cash,
             max((pp.created_at at time zone 'America/Sao_Paulo')::date) as last_on
        from contacts.partner_payments pp
       where pp.agreement_id = pa.id
         and pp.status = 'completed'
    ) paid on true
    left join lateral (
      select sum(x.sale_amount) as amount,
             count(*) as cnt,
             sum(coalesce(c.cmv, 0)) as cmv
        from (
          select distinct on (asa.sale_order_id) asa.sale_order_id, asa.athlete_id, asa.sale_amount
            from contacts.athlete_sale_attributions asa
            join orders.v_paid_sales vps on vps.sale_order_id = asa.sale_order_id
           where asa.sold_at::date between coalesce(pa.starts_at, pa.ends_at) and pa.ends_at
           order by asa.sale_order_id, asa.created_at desc
        ) x
        left join lateral (
          select sum(coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0))) as cmv
            from orders.sale_order_items soi
            left join catalog.products pr on pr.id = soi.product_id
           where soi.sale_order_id = x.sale_order_id
        ) c on true
       where x.athlete_id = a.id
    ) sales on true
   where pa.status <> 'cancelled'
     and pa.total_amount > 0
     and pa.ends_at between p_start and p_end
     and (a.is_active or coalesce(paid.products, 0) + coalesce(paid.cash, 0) > 0)
   order by pa.ends_at, a.name;
$$;
