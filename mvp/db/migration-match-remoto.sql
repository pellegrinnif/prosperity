-- Match remoto (16 dez 2026): item necessário do projeto marcado como
-- remoto não exige o raio de 1 km no match (ex.: assessoria jurídica de
-- um advogado para uma comunidade). Padrão FALSE = presencial/local,
-- comportamento atual intacto. Idempotente.
ALTER TABLE classificacoes_cbo_projeto
  ADD COLUMN IF NOT EXISTS remoto BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE categorias_recursos
  ADD COLUMN IF NOT EXISTS remoto BOOLEAN NOT NULL DEFAULT FALSE;
