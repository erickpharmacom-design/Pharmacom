-- Permutas do período, como contas a pagar: um ciclo por parceiro com vencimento no período,
-- o que foi entregue (produtos e dinheiro) e quando. Parceiro desativado só aparece se recebeu algo.
create or replace function contacts.get_partner_cycles_by_period(p_start date, p_end date)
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
  last_paid_on date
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
         paid.last_on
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
   where pa.status <> 'cancelled'
     and pa.total_amount > 0
     and pa.ends_at between p_start and p_end
     and (a.is_active or coalesce(paid.products, 0) + coalesce(paid.cash, 0) > 0)
   order by pa.ends_at, a.name;
$$;
