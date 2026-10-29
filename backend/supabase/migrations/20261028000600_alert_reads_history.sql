-- Histórico dos pontos de atenção limpos: guarda o texto do ponto no momento em que foi
-- limpo, para o histórico mostrar o que era mesmo depois que o alerta deixa de existir.
alter table hub.alert_reads
  add column if not exists label text,
  add column if not exists detail text,
  add column if not exists value text;
