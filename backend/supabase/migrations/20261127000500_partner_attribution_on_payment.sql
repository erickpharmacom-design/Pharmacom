-- Venda paga de lead vinculado a parceiro volta a ser atribuída na hora do pagamento.
-- O gatilho trg_process_athlete_acquisition (orders.abacatepay_payments) estava desativado em
-- produção, e só a baixa de recebimento no financeiro chamava a atribuição. Vendas pelo link
-- da InfinitePay e vendas manuais pagas só entravam quando alguém rodava a atribuição em lote
-- (ex.: pedido 816, lead do Erick Backer, pago em 25/11 e fora da receita do parceiro).
--   1. Reativa o gatilho: cobre todo caminho que marca o pagamento como pago e processado.
--      A função é idempotente (não atribui duas vezes) e, se falhar, grava em
--      contacts.athlete_attribution_errors sem travar o pagamento.
--   2. Atribui as vendas pagas que ficaram de fora e tinham lead válido na data.

ALTER TABLE orders.abacatepay_payments ENABLE TRIGGER trg_process_athlete_acquisition;

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT ps.sale_order_id
      FROM orders.v_paid_sales ps
     WHERE NOT EXISTS (
             SELECT 1 FROM contacts.athlete_sale_attributions asa
              WHERE asa.sale_order_id = ps.sale_order_id
           )
     ORDER BY ps.sold_at, ps.sale_order_id
  LOOP
    PERFORM contacts.process_athlete_acquisition_sale(r.sale_order_id::text);
  END LOOP;
END;
$$;
