-- Busca inteligente por significado (18 dez 2026): vetor do conteúdo
-- de cada projeto (título, descrição, habilidades/recursos, lugar)
-- gerado pelo Gemini gratuito; hash do texto para saber quando regerar.
-- Idempotente. Depois de aplicar, gerar os vetores da base existente:
--   node scripts/gerar-embeddings.js
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS embedding JSONB;
ALTER TABLE projetos ADD COLUMN IF NOT EXISTS embedding_texto_hash TEXT;
