-- Lista de parceiros: além do total de vendas, as vendas do ciclo atual e o CMV delas, para o
-- retorno do mês (mesma base do "Resultado por parceiro": uma atribuição por pedido, só venda paga).
drop function if exists contacts.get_partner_cycles();

create function contacts.get_partner_cycles()
returns table (
  partner_id bigint,
  agreement_id bigint,
  starts_at date,
  ends_at date,
  total_amount numeric,
  paid_products numeric,
  paid_cash numeric,
  sales_amount numeric,
  sales_count bigint,
  cycle_sales_amount numeric,
  cycle_sales_count bigint,
  cycle_sales_cmv numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id,
         cur.id,
         cur.starts_at,
         cur.ends_at,
         coalesce(cur.total_amount, 0),
         coalesce(paid.products, 0),
         coalesce(paid.cash, 0),
         coalesce(sales.amount, 0),
         coalesce(sales.cnt, 0),
         coalesce(cyc.amount, 0),
         coalesce(cyc.cnt, 0),
         round(coalesce(cyc.cmv, 0), 2)
    from contacts.athletes a
    left join lateral (
      select pa.id, pa.starts_at, pa.ends_at, pa.total_amount
        from contacts.partner_agreements pa
       where pa.partner_id = a.id
         and pa.status <> 'cancelled'
       order by (pa.status = 'active') desc, pa.ends_at desc nulls last, pa.id desc
       limit 1
    ) cur on true
    left join lateral (
      select sum(pp.amount) filter (where pp.payment_type = 'product') as products,
             sum(pp.amount) filter (where pp.payment_type = 'cash') as cash
        from contacts.partner_payments pp
       where pp.agreement_id = cur.id
         and pp.status = 'completed'
    ) paid on true
    left join lateral (
      select sum(asa.sale_amount) as amount, count(*) as cnt
        from contacts.athlete_sale_attributions asa
       where asa.athlete_id = a.id
    ) sales on true
    left join lateral (
      select sum(x.sale_amount) as amount,
             count(*) as cnt,
             sum(coalesce(c.cmv, 0)) as cmv
        from (
          select distinct on (asa.sale_order_id) asa.sale_order_id, asa.athlete_id, asa.sale_amount
            from contacts.athlete_sale_attributions asa
            join orders.v_paid_sales vps on vps.sale_order_id = asa.sale_order_id
           where cur.id is not null
             and asa.sold_at::date between coalesce(cur.starts_at, cur.ends_at) and cur.ends_at
           order by asa.sale_order_id, asa.created_at desc
        ) x
        left join lateral (
          select sum(coalesce(soi.cmv_cost, soi.quantity * coalesce(pr.cost_price, 0))) as cmv
            from orders.sale_order_items soi
            left join catalog.products pr on pr.id = soi.product_id
           where soi.sale_order_id = x.sale_order_id
        ) c on true
       where x.athlete_id = a.id
    ) cyc on true
   where a.is_active;
$$;
