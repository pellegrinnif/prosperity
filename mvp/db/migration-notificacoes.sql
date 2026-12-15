-- Migração: notificações dentro da plataforma (15 dez 2026).
-- Rode no Dell com: psql -d prosperidade_mvp -f db/migration-notificacoes.sql
-- Idempotente: pode rodar mais de uma vez sem erro.
--
-- Avisos in-app (sem e-mail/push nesta etapa): pedido de participação
-- avisa o dono do projeto; aprovação/recusa avisa quem solicitou.
-- Só o destinatário vê as suas (usuario_id). Sem esta migração, os
-- eventos continuam funcionando e nenhum aviso é gravado.

CREATE TABLE IF NOT EXISTS notificacoes (
  id SERIAL PRIMARY KEY,
  usuario_id INT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo VARCHAR(40) NOT NULL,
  projeto_id INT REFERENCES projetos(id) ON DELETE CASCADE,
  titulo VARCHAR(200) NOT NULL,
  mensagem TEXT NOT NULL,
  lida BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notificacoes_usuario
  ON notificacoes(usuario_id, lida, criado_em DESC);
