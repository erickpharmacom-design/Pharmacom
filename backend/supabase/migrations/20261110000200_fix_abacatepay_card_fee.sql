-- Issue #36: de 27/05 a 21/07/2026, 30 pedidos no cartão da AbacatePay gravaram a taxa do cartão
-- dentro do valor do pedido (R$ 2.802,40 a mais no faturamento). A taxa é paga pelo cliente e não
-- é faturamento (RN-21): o total do pedido volta a ser sem a taxa. A taxa continua em
-- payment_fee_value e o pagamento (abacatepay_payments) não muda: é o que o cliente pagou.
-- O valor anterior de cada pedido fica em hub.audit_log. Rodar de novo não corrige duas vezes.

with fixed as (
  select so.id, so.total_amount as before_total, so.payment_fee_value as fee
    from orders.sale_orders so
    join orders.abacatepay_payments p on p.sale_order_id = so.id
   where p.payment_type = 'credit_card'
     and p.payment_status = 'paid'
     and coalesce(p.paid_at, so.created_at)::date between date '2026-05-27' and date '2026-07-21'
     and coalesce(so.payment_fee_value, 0) > 0
     and not exists (
       select 1 from hub.audit_log a
        where a.entity = 'sale_order_card_fee' and a.entity_id = so.id::text
     )
), updated as (
  update orders.sale_orders so
     set total_amount = so.total_amount - f.fee,
         updated_at = now()
    from fixed f
   where so.id = f.id
  returning so.id, so.total_amount
)
insert into hub.audit_log (user_id, area, action, entity, entity_id, details)
select null, 'orders', 'edit', 'sale_order_card_fee', u.id::text,
       jsonb_build_object('issue', 36, 'before_total', f.before_total, 'after_total', u.total_amount, 'fee', f.fee)
  from updated u
  join fixed f on f.id = u.id;
