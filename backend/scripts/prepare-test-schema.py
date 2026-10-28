"""Ajusta um pg_dump --schema-only de produção para carregar no Postgres de testes (Docker).

Uso: python3 scripts/prepare-test-schema.py <dump.sql>  (grava supabase/schema/production.sql)
Remove extensões, gatilhos de evento e publicações do Supabase — tabelas e funções ficam intactas.
"""
import re
import sys
from pathlib import Path

source = Path(sys.argv[1]).read_text()
cleaned = re.sub(r"^(CREATE EXTENSION|COMMENT ON EXTENSION)[^\n]*\n", "", source, flags=re.M)
# Gatilhos de evento e publicação internos do Supabase (GraphQL, Realtime, PostgREST).
cleaned = re.sub(r"^CREATE (EVENT TRIGGER|PUBLICATION) .*?;\n", "", cleaned, flags=re.M | re.S)
cleaned = re.sub(r"^ALTER PUBLICATION .*?;\n", "", cleaned, flags=re.M | re.S)
header = "-- Estrutura de produção (sem dados) para os testes em Docker. Gerado por scripts/prepare-test-schema.py.\n"
Path(__file__).resolve().parent.parent.joinpath("supabase/schema/production.sql").write_text(header + cleaned)
