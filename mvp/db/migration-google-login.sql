-- Migração: login com Google (15 dez 2026).
-- Rode no Dell com: psql -d prosperidade_mvp -f db/migration-google-login.sql
-- Idempotente: pode rodar mais de uma vez sem erro.
--
-- O que muda:
-- - usuarios.google_sub: identificador estável da conta Google (o "sub"
--   do token), único quando presente. Contas só de e-mail/senha ficam NULL.
-- - usuarios.senha_hash passa a aceitar NULL: conta criada só com Google
--   não tem senha própria (o acesso é pelo Google). Contas com senha
--   continuam com hash normalmente.
-- Sem esta migração, o login com Google responde erro claro pedindo para
-- aplicá-la (o cadastro/login por e-mail e senha não muda).

ALTER TABLE usuarios
  ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_google_sub
  ON usuarios(google_sub)
  WHERE google_sub IS NOT NULL;

ALTER TABLE usuarios
  ALTER COLUMN senha_hash DROP NOT NULL;
