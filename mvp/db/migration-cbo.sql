-- Migração CBO (10 dez 2026) — classificação das habilidades/competências
-- de cada usuário segundo a CBO (Classificação Brasileira de Ocupações),
-- para futuras análises de match com as habilidades/recursos necessários
-- aos projetos.
--
-- O match continua por regra de texto (colunas *_norm); esta tabela só
-- guarda a sugestão de CBO por item. Rode com:
--   psql -d prosperidade -f db/migration-cbo.sql
-- É idempotente: pode rodar mais de uma vez sem duplicar nada.

-- normalizar_cbo(): mesma regra do normalizar() de src/utils/normalize.js
-- (minúsculas, sem acentos, plural -> singular, "re" perde o "e" final,
-- palavra única terminada em "a" vira "o"). Usada só no retropreenchimento
-- abaixo, para a chave ser a mesma que o aplicativo usa.
CREATE OR REPLACE FUNCTION normalizar_cbo(p_texto TEXT) RETURNS TEXT AS $$
  WITH base AS (
    SELECT regexp_replace(
      translate(lower($1),
        'áàâãéèêíïóôõöúçñ',
        'aaaaeeiioooucn'),
      '\s+', ' ', 'g') AS s
  ),
  sem_s AS (
    SELECT CASE WHEN s LIKE '%s' THEN left(s, -1) ELSE s END AS s FROM base
  ),
  sem_re AS (
    SELECT CASE WHEN s LIKE '%re' THEN left(s, -1) ELSE s END AS s FROM sem_s
  )
  SELECT CASE
    WHEN s = '' THEN ''
    WHEN position(' ' IN s) = 0 AND s LIKE '%a' THEN left(s, -1) || 'o'
    ELSE s
  END FROM sem_re;
$$ LANGUAGE sql IMMUTABLE;

CREATE TABLE IF NOT EXISTS classificacoes_cbo (
  id SERIAL PRIMARY KEY,
  usuario_id INT NOT NULL REFERENCES usuarios(id),
  -- De qual lista do perfil veio o item: habilidade ou competência.
  origem_lista VARCHAR(20) NOT NULL CHECK (origem_lista IN ('habilidade','competencia')),
  texto_original VARCHAR(150) NOT NULL,
  texto_norm VARCHAR(150) NOT NULL,
  cbo_codigo VARCHAR(10),
  cbo_titulo VARCHAR(150),
  -- De onde veio a sugestão: 'mapa' (mapa curado), 'ia' (gancho de IA) ou
  -- 'manual' (correção do próprio usuário). Nulo = sem correspondência.
  origem_classificacao VARCHAR(10) CHECK (origem_classificacao IN ('mapa','ia','manual')),
  confirmado BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(usuario_id, origem_lista, texto_norm)
);

CREATE INDEX IF NOT EXISTS idx_cbo_usuario ON classificacoes_cbo(usuario_id);
CREATE INDEX IF NOT EXISTS idx_cbo_codigo ON classificacoes_cbo(cbo_codigo);

-- Retropreenche as habilidades/competências já cadastradas, sem código:
-- a classificação acontece no próximo salvamento do perfil ou do cadastro.
INSERT INTO classificacoes_cbo (usuario_id, origem_lista, texto_original, texto_norm)
SELECT u.id, 'habilidade', h, normalizar_cbo(h)
FROM usuarios u, unnest(u.habilidades) AS h
ON CONFLICT (usuario_id, origem_lista, texto_norm) DO NOTHING;

INSERT INTO classificacoes_cbo (usuario_id, origem_lista, texto_original, texto_norm)
SELECT u.id, 'competencia', c, normalizar_cbo(c)
FROM usuarios u, unnest(u.competencias) AS c
ON CONFLICT (usuario_id, origem_lista, texto_norm) DO NOTHING;
