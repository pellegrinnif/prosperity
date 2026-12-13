-- Migração texto original (13 dez 2026).
--
-- Fusão dos blocos de habilidades/recursos num bloco único (pedido do
-- Fernando ao validar a release f30b130): a pessoa descreve por texto ou
-- por voz numa caixa só, o sistema organiza em itens (chips) e guarda
-- AS DUAS coisas — o texto original descrito e os itens organizados.
-- As listas de itens continuam nas colunas de sempre (habilidades,
-- recursos, habilidades_necessarias, recursos_necessarios); esta
-- migração só acrescenta as colunas do texto original:
--   usuarios.habilidades_texto, usuarios.recursos_texto
--   projetos.habilidades_necessarias_texto, projetos.recursos_necessarios_texto
--
-- Rode depois de db/schema.sql (e das migrações anteriores, se já rodou):
--   psql -d prosperidade_mvp -f db/migration-texto-original.sql
-- É idempotente: pode rodar mais de uma vez sem duplicar nem apagar dados.
-- Sem esta migração, o aplicativo continua funcionando: grava só os itens
-- e o texto original não é guardado (a tela mostra os itens ao reabrir).

BEGIN;

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS habilidades_texto TEXT;
ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS recursos_texto TEXT;
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS habilidades_necessarias_texto TEXT;
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS recursos_necessarios_texto TEXT;

COMMIT;
