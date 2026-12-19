#!/usr/bin/env bash
# Aplica as migrations em um banco NOVO e descartável e roda os testes SQL (RLS, integridade, fila).
#
# Requer um servidor PostgreSQL 15+ acessível com um usuário capaz de criar bancos/roles,
# configurado pelas variáveis padrão do libpq: PGHOST, PGPORT, PGUSER (e PGPASSWORD, se houver).
# ATENÇÃO: nunca aponte para o banco de produção/Supabase real. O script cria e apaga um banco próprio.
set -euo pipefail

cd "$(dirname "$0")/.."
DB="comissio_test_$$"
PSQL=(psql -v ON_ERROR_STOP=1 -q)

cleanup() { "${PSQL[@]}" -d postgres -c "drop database if exists ${DB}" >/dev/null 2>&1 || true; }
trap cleanup EXIT

"${PSQL[@]}" -d postgres -c "create database ${DB}"
"${PSQL[@]}" -d "$DB" -f supabase/tests/00_supabase_shim.sql

for f in supabase/migrations/*.sql; do
  echo ">> migration: $f"
  "${PSQL[@]}" -d "$DB" -f "$f"
done

echo ">> testes SQL"
"${PSQL[@]}" -d "$DB" -f supabase/tests/01_rls_and_integrity.sql 2>&1 | grep -E "NOTICE|ERROR|FAIL" | sed 's/^psql:[^ ]* //'
