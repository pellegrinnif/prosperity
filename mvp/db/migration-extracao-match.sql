-- Migração extração + match graduado (12 dez 2026).
--
-- Quatro incrementos aprovados pelo Fernando ao testar o esqueleto:
--   1. Imagem do projeto: coluna projetos.imagem_path (upload local).
--   2. Campo único de habilidades/competências ("o que você sabe e gosta
--      de fazer"): competencias são juntadas em habilidades e a coluna
--      competencias fica vazia (mantida por compatibilidade).
--   3. Extração + match graduado: classificação CBO também para as
--      habilidades necessárias dos projetos (classificacoes_cbo_projeto)
--      e categoria para cada item de recurso, do usuário e do projeto
--      (categorias_recursos).
--   4. Mídia no chat do projeto (decisão de 12 dez 2026): imagem e
--      mensagem de voz gravada entram no piloto; vídeo fica para depois.
--      Mídia de chat é PRIVADA: os arquivos ficam fora da pasta pública
--      (midia-chat/, nunca servida estaticamente) e só são entregues por
--      rota autenticada para dono e participantes aprovados.
--
-- Rode depois de db/schema.sql e db/seed.sql (a db/migration-cbo.sql pode
-- ter rodado antes ou não — esta migração cria o que faltar):
--   psql -d prosperidade -f db/migration-extracao-match.sql
-- É idempotente: pode rodar mais de uma vez sem duplicar nem apagar dados.
--
-- Os códigos CBO do retropreenchimento vêm do mapa curado de
-- src/utils/cbo.js (códigos confirmados na CBO 2002; fontes no README).
-- Nunca se inventa um código: item sem correspondência fica sem código.
-- As categorias do retropreenchimento espelham o dicionário de
-- src/utils/recursos.js (fonte da verdade); o aplicativo reclassifica a
-- cada salvamento.

BEGIN;

-- normalizar_cbo(): mesma regra do normalizar() de src/utils/normalize.js.
-- (Cópia da função da db/migration-cbo.sql, para esta migração ser
-- autossuficiente.)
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

-- Mapa curado de CBO por texto normalizado (espelho de src/utils/cbo.js,
-- incluindo a variante plural de expressões, ex.: 'auxiliares de cozinha').
-- Devolve 'codigo|titulo' ou NULL quando não há correspondência segura.
CREATE OR REPLACE FUNCTION cbo_do_mapa(p_texto_norm TEXT) RETURNS TEXT AS $$
  SELECT CASE p_texto_norm
    WHEN 'pedreiro' THEN '7152-10|Pedreiro'
    WHEN 'pintor' THEN '7166-10|Pintor de obras'
    WHEN 'pintor de obras' THEN '7166-10|Pintor de obras'
    WHEN 'pintor de obra' THEN '7166-10|Pintor de obras'
    WHEN 'jardineiro' THEN '6220-10|Jardineiro'
    WHEN 'cozinheiro' THEN '5132-05|Cozinheiro geral'
    WHEN 'cozinheiro geral' THEN '5132-05|Cozinheiro geral'
    WHEN 'auxiliar de cozinha' THEN '5135-05|Auxiliar de cozinha'
    WHEN 'auxiliares de cozinha' THEN '5135-05|Auxiliar de cozinha'
    WHEN 'eletricisto' THEN '7156-10|Eletricista de instalações'
    WHEN 'eletricista de instalacoe' THEN '7156-10|Eletricista de instalações'
    WHEN 'encanador' THEN '7241-10|Encanador'
    WHEN 'costureiro' THEN '7632-10|Costureiro, em geral'
    WHEN 'carpinteiro' THEN '7155-05|Carpinteiro'
    WHEN 'servente de obra' THEN '7170-20|Servente de obras'
    WHEN 'servente de obras' THEN '7170-20|Servente de obras'
    WHEN 'biologo' THEN '2211-05|Biólogo'
    WHEN 'nutricionisto' THEN '2237-10|Nutricionista'
    ELSE NULL
  END;
$$ LANGUAGE sql IMMUTABLE;

-- Categoria de recurso por palavras-chave (espelho resumido do dicionário
-- de src/utils/recursos.js; a ordem importa: mais específico primeiro).
-- Devolve a categoria; 'outros' quando nada casa.
CREATE OR REPLACE FUNCTION categoria_recurso_sql(p_texto_norm TEXT) RETURNS TEXT AS $$
  -- Os padrões usam a forma normalizada (sem acentos; palavra única
  -- terminada em "a" vira "o": panelas->panelo, ferramentas->ferramento),
  -- por isso várias terminações aparecem como [ao].
  SELECT CASE
    WHEN p_texto_norm ~ '(carro de som|divulgacao|panfleto|cartaz|banner|redes socia|instagram|facebook|whatsapp|fotografi[ao]|filmagem|grafic[ao]|impressao|microfone|caixa de som|megafone|comunicacao|midi[ao])'
      THEN 'divulgacao_comunicacao'
    WHEN p_texto_norm ~ '(juridico|advogado|advocaci[ao]|documentacao|contrato|alvar[ao]|licenc[ao]|autorizacao|cartorio|estatuto|contabilidade|contador|nota fiscal)'
      THEN 'juridico_legal'
    WHEN p_texto_norm ~ '(dinheiro|financeiro|verb[ao]|patrocinio|financiamento|emprestimo|vaquinh[ao]|arrecadacao|custeio|investimento)'
      THEN 'financeiro'
    WHEN p_texto_norm ~ '(transporte|caminhonete|caminhao|onibu|motociclet[ao]|biciclet[ao]|carret[ao]|frete|caron[ao]|combustivel|gasolin[ao]|diesel|veiculo|trator|\mcarro\M|\mvan\M|\mmoto\M)'
      THEN 'transporte'
    WHEN p_texto_norm ~ '(espaco|salao|galpao|terreno|quadr[ao]|auditorio|igrej[ao]|escol[ao]|sede|armazem|deposito|predio|quintal|prac[ao]|barracao|centro comunitario|\msal[ao]\M|\mlocal\M|\mcas[ao]\M)'
      THEN 'espaco'
    WHEN p_texto_norm ~ '(voluntario|mao de obra|ajudante|mutirao|disponibilidade|mentori[ao]|cuidador|monitor|pesso[ao]|\mtempo\M|\mequipe\M)'
      THEN 'humano_tempo'
    WHEN p_texto_norm ~ '(ferrament[ao]|equipamento|furadeir[ao]|parafusadeir[ao]|serr[ao]|martelo|alicate|escad[ao]|andaime|betoneir[ao]|compressor|gerador|rocadeir[ao]|motosserr[ao]|enxad[ao]|carrinho de mao|carriol[ao]|pincel|pincei|rolo de pintura|panel[ao]|fogao|geladeir[ao]|freezer|\mmes[ao]\M|cadeir[ao]|tend[ao]|computador|notebook|impressor[ao]|projetor|maquina de costura|utensilio|balde|mangueir[ao]|lixadeir[ao])'
      THEN 'ferramentas_equipamentos'
    WHEN p_texto_norm ~ '(material|tint[ao]|cimento|arei[ao]|brit[ao]|madeir[ao]|caibro|tijolo|bloco|telh[ao]|prego|parafuso|\mcol[ao]\M|massa corrida|argamass[ao]|ferro|cano|\mfio\M|cabo|lampad[ao]|semente|mud[ao]|adubo|terr[ao]|substrato|ingrediente|alimento|comid[ao]|cesta basica|roup[ao]|tecido|papel|papelao|plastico|vidro|verniz|lix[ao]|rejunte|piso|azulejo|port[ao]|janel[ao])'
      THEN 'materiais'
    ELSE 'outros'
  END;
$$ LANGUAGE sql IMMUTABLE;

-- 1) Imagem do projeto -----------------------------------------------------
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS imagem_path VARCHAR(500);

-- 2) Campo único: junta competencias em habilidades (sem duplicar) e
--    esvazia competencias/competencias_norm. Segunda execução: nada a fazer.
UPDATE usuarios u SET
  habilidades = u.habilidades || COALESCE((
    SELECT array_agg(c ORDER BY ord)
    FROM unnest(u.competencias) WITH ORDINALITY AS t(c, ord)
    WHERE normalizar_cbo(c) <> ALL (
      SELECT normalizar_cbo(h) FROM unnest(u.habilidades) AS h
    )
  ), '{}'::text[]),
  habilidades_norm = u.habilidades_norm || COALESCE((
    SELECT array_agg(n ORDER BY ord)
    FROM unnest(u.competencias_norm) WITH ORDINALITY AS t(n, ord)
    WHERE n <> ALL (SELECT x FROM unnest(u.habilidades_norm) AS x)
  ), '{}'::text[]),
  competencias = '{}',
  competencias_norm = '{}',
  atualizado_em = now()
WHERE cardinality(u.competencias) > 0;

-- Classificações CBO do usuário (cria se a migração CBO não rodou; mesma
-- definição de db/migration-cbo.sql).
CREATE TABLE IF NOT EXISTS classificacoes_cbo (
  id SERIAL PRIMARY KEY,
  usuario_id INT NOT NULL REFERENCES usuarios(id),
  origem_lista VARCHAR(20) NOT NULL CHECK (origem_lista IN ('habilidade','competencia')),
  texto_original VARCHAR(150) NOT NULL,
  texto_norm VARCHAR(150) NOT NULL,
  cbo_codigo VARCHAR(10),
  cbo_titulo VARCHAR(150),
  origem_classificacao VARCHAR(10) CHECK (origem_classificacao IN ('mapa','ia','manual')),
  confirmado BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(usuario_id, origem_lista, texto_norm)
);
CREATE INDEX IF NOT EXISTS idx_cbo_usuario ON classificacoes_cbo(usuario_id);
CREATE INDEX IF NOT EXISTS idx_cbo_codigo ON classificacoes_cbo(cbo_codigo);

-- Absorve as linhas antigas de 'competencia' na lista única: copia a
-- correção manual para a linha 'habilidade' duplicada, apaga duplicadas
-- e converte o restante.
UPDATE classificacoes_cbo h
SET cbo_codigo = c.cbo_codigo, cbo_titulo = c.cbo_titulo,
    origem_classificacao = 'manual', confirmado = c.confirmado,
    atualizado_em = now()
FROM classificacoes_cbo c
WHERE h.usuario_id = c.usuario_id
  AND h.origem_lista = 'habilidade'
  AND c.origem_lista = 'competencia'
  AND h.texto_norm = c.texto_norm
  AND c.origem_classificacao = 'manual'
  AND h.origem_classificacao IS DISTINCT FROM 'manual';

DELETE FROM classificacoes_cbo c
USING classificacoes_cbo h
WHERE c.usuario_id = h.usuario_id
  AND c.origem_lista = 'competencia'
  AND h.origem_lista = 'habilidade'
  AND c.texto_norm = h.texto_norm;

UPDATE classificacoes_cbo
SET origem_lista = 'habilidade', atualizado_em = now()
WHERE origem_lista = 'competencia';

-- Retropreenche classificações das habilidades atuais (com código do mapa
-- quando houver) e completa o código das linhas ainda sem classificação.
-- Correções manuais e sugestões de IA nunca são sobrescritas.
INSERT INTO classificacoes_cbo
  (usuario_id, origem_lista, texto_original, texto_norm, cbo_codigo, cbo_titulo, origem_classificacao)
SELECT u.id, 'habilidade', h, normalizar_cbo(h),
       split_part(cbo_do_mapa(normalizar_cbo(h)), '|', 1),
       split_part(cbo_do_mapa(normalizar_cbo(h)), '|', 2),
       CASE WHEN cbo_do_mapa(normalizar_cbo(h)) IS NULL THEN NULL ELSE 'mapa' END
FROM usuarios u, unnest(u.habilidades) AS h
ON CONFLICT (usuario_id, origem_lista, texto_norm) DO NOTHING;

UPDATE classificacoes_cbo
SET cbo_codigo = split_part(cbo_do_mapa(texto_norm), '|', 1),
    cbo_titulo = split_part(cbo_do_mapa(texto_norm), '|', 2),
    origem_classificacao = 'mapa',
    atualizado_em = now()
WHERE cbo_codigo IS NULL
  AND origem_classificacao IS NULL
  AND cbo_do_mapa(texto_norm) IS NOT NULL;

-- 3) Classificação CBO das habilidades necessárias dos projetos ----------
CREATE TABLE IF NOT EXISTS classificacoes_cbo_projeto (
  id SERIAL PRIMARY KEY,
  projeto_id INT NOT NULL REFERENCES projetos(id) ON DELETE CASCADE,
  texto_original VARCHAR(150) NOT NULL,
  texto_norm VARCHAR(150) NOT NULL,
  cbo_codigo VARCHAR(10),
  cbo_titulo VARCHAR(150),
  origem_classificacao VARCHAR(10) CHECK (origem_classificacao IN ('mapa','ia','manual')),
  confirmado BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(projeto_id, texto_norm)
);
CREATE INDEX IF NOT EXISTS idx_cbo_projeto_projeto ON classificacoes_cbo_projeto(projeto_id);
CREATE INDEX IF NOT EXISTS idx_cbo_projeto_codigo ON classificacoes_cbo_projeto(cbo_codigo);

-- Retropreenche a partir das habilidades necessárias já cadastradas
-- (inclusive os projetos do seed), com código do mapa quando houver.
INSERT INTO classificacoes_cbo_projeto
  (projeto_id, texto_original, texto_norm, cbo_codigo, cbo_titulo, origem_classificacao)
SELECT p.id, h, normalizar_cbo(h),
       split_part(cbo_do_mapa(normalizar_cbo(h)), '|', 1),
       split_part(cbo_do_mapa(normalizar_cbo(h)), '|', 2),
       CASE WHEN cbo_do_mapa(normalizar_cbo(h)) IS NULL THEN NULL ELSE 'mapa' END
FROM projetos p, unnest(p.habilidades_necessarias) AS h
ON CONFLICT (projeto_id, texto_norm) DO NOTHING;

UPDATE classificacoes_cbo_projeto
SET cbo_codigo = split_part(cbo_do_mapa(texto_norm), '|', 1),
    cbo_titulo = split_part(cbo_do_mapa(texto_norm), '|', 2),
    origem_classificacao = 'mapa',
    atualizado_em = now()
WHERE cbo_codigo IS NULL
  AND origem_classificacao IS NULL
  AND cbo_do_mapa(texto_norm) IS NOT NULL;

-- 4) Categoria de cada item de recurso (usuário ou projeto) ---------------
CREATE TABLE IF NOT EXISTS categorias_recursos (
  id SERIAL PRIMARY KEY,
  usuario_id INT REFERENCES usuarios(id),
  projeto_id INT REFERENCES projetos(id) ON DELETE CASCADE,
  texto_original VARCHAR(150) NOT NULL,
  texto_norm VARCHAR(150) NOT NULL,
  categoria VARCHAR(40) NOT NULL DEFAULT 'outros' CHECK (categoria IN (
    'materiais','ferramentas_equipamentos','espaco','transporte',
    'financeiro','humano_tempo','juridico_legal','divulgacao_comunicacao',
    'outros')),
  origem VARCHAR(12) CHECK (origem IN ('dicionario','ia','manual')),
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((usuario_id IS NULL) <> (projeto_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_rec_usuario
  ON categorias_recursos(usuario_id, texto_norm);
CREATE UNIQUE INDEX IF NOT EXISTS idx_cat_rec_projeto
  ON categorias_recursos(projeto_id, texto_norm);

-- Retropreenche os recursos já cadastrados (usuários e projetos do seed),
-- com a categoria do dicionário quando houver correspondência.
INSERT INTO categorias_recursos (usuario_id, texto_original, texto_norm, categoria, origem)
SELECT u.id, r, normalizar_cbo(r),
       categoria_recurso_sql(normalizar_cbo(r)),
       CASE WHEN categoria_recurso_sql(normalizar_cbo(r)) = 'outros' THEN NULL ELSE 'dicionario' END
FROM usuarios u, unnest(u.recursos) AS r
ON CONFLICT (usuario_id, texto_norm) DO NOTHING;

INSERT INTO categorias_recursos (projeto_id, texto_original, texto_norm, categoria, origem)
SELECT p.id, r, normalizar_cbo(r),
       categoria_recurso_sql(normalizar_cbo(r)),
       CASE WHEN categoria_recurso_sql(normalizar_cbo(r)) = 'outros' THEN NULL ELSE 'dicionario' END
FROM projetos p, unnest(p.recursos_necessarios) AS r
ON CONFLICT (projeto_id, texto_norm) DO NOTHING;

-- Completa a categoria de linhas ainda em 'outros' sem origem (ex.: criadas
-- por uma execução anterior desta migração com dicionário menor).
UPDATE categorias_recursos
SET categoria = categoria_recurso_sql(texto_norm),
    origem = 'dicionario',
    atualizado_em = now()
WHERE categoria = 'outros'
  AND origem IS NULL
  AND categoria_recurso_sql(texto_norm) <> 'outros';


-- 5) Mídia no chat: imagem e mensagem de voz gravada -----------------------
-- tipo_midia já existe no schema ('texto' por padrão); mensagens antigas
-- continuam 'texto'. arquivo_path guarda só o nome do arquivo em
-- midia-chat/ (pasta privada, fora do /uploads público).
ALTER TABLE chat_mensagens ADD COLUMN IF NOT EXISTS arquivo_path VARCHAR(500);
ALTER TABLE chat_mensagens ADD COLUMN IF NOT EXISTS mime VARCHAR(100);
ALTER TABLE chat_mensagens ADD COLUMN IF NOT EXISTS tamanho_bytes BIGINT;
ALTER TABLE chat_mensagens ADD COLUMN IF NOT EXISTS duracao_seg INT;

-- Garante que tipo_midia só aceite os tipos conhecidos (idempotente:
-- recria a restrição com o mesmo nome).
ALTER TABLE chat_mensagens DROP CONSTRAINT IF EXISTS chat_mensagens_tipo_midia_check;
ALTER TABLE chat_mensagens ADD CONSTRAINT chat_mensagens_tipo_midia_check
  CHECK (tipo_midia IN ('texto', 'imagem', 'audio'));

COMMIT;
