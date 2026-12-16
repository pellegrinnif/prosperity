-- Esqueci minha senha (16 dez 2026): pedidos de redefinição com token
-- de uso único. Só o hash SHA-256 do token fica no banco; o token em si
-- vai apenas no link enviado por e-mail. Validade de 1 hora.
CREATE TABLE IF NOT EXISTS redefinicoes_senha (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expira_em TIMESTAMPTZ NOT NULL,
  usado_em TIMESTAMPTZ,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_redefinicoes_usuario ON redefinicoes_senha(usuario_id);
