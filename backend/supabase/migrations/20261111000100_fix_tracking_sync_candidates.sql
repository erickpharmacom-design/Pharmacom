-- Corrige orders.get_melhor_envio_tracking_sync_candidates: os pedidos novos ficavam
-- sem atualização de rastreio (presos em "Frete liberado").
--   1. O Melhor Envio grava cancelado como 'canceled' (um "l"), mas a função só tirava
--      'cancelled' da fila: os envios cancelados ficavam nela para sempre.
--   2. O lote (máx. 100) vinha dos mais antigos, que ocupavam todas as vagas. Agora vem
--      primeiro quem foi conferido há mais tempo: orders.apply_melhor_envio_tracking_sync
--      atualiza occurrence_at a cada conferência, então a fila gira e ninguém fica de fora.
-- Mesma assinatura e mesmas colunas (as permissões continuam as mesmas).

CREATE OR REPLACE FUNCTION orders.get_melhor_envio_tracking_sync_candidates(p_limit integer DEFAULT 100) RETURNS TABLE(tracking_id bigint, sale_order_id bigint, current_tracking_status text, melhor_envio_order_id text, melhor_envio_protocol text, tracking_code text, created_at timestamp with time zone)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'orders', 'public'
    AS $$
  select
    sot.id as tracking_id,
    sot.sale_order_id,
    sot.status as current_tracking_status,
    sot.melhor_envio_order_id,
    sot.melhor_envio_protocol,
    sot.tracking_code,
    sot.created_at
  from orders.sale_order_tracking sot
  where sot.melhor_envio_order_id is not null
    and sot.status not in ('delivered', 'cancelled', 'canceled')
  order by sot.occurrence_at asc, sot.id asc
  limit greatest(1, least(coalesce(p_limit, 100), 100));
$$;
