// Busca inteligente por significado (embeddings), 18 dez 2026.
// Quem procura e quem oferece usam palavras complementares ("quero
// aprender bordado" x "ensino bordado"), que a busca literal não casa.
// Cada projeto vira um vetor do seu conteúdo e a frase da busca vira
// outro vetor; a ordem é por proximidade de significado (cosseno).
// Modelo: GEMINI_EMBEDDING_MODEL no .env (padrão gemini-embedding-001),
// mesma chave gratuita do Gemini. Sem chave ou em qualquer falha,
// devolve null e quem chama usa a busca textual — nunca bloqueia.
const crypto = require('crypto');

const MODELO_PADRAO = 'gemini-embedding-001';
const DIMENSOES = 768;

function embeddingsDisponiveis() {
  return !!process.env.GEMINI_API_KEY;
}

// Texto que representa o projeto na busca: título, descrição,
// habilidades e recursos necessários e lugar (bairro/cidade/UF —
// nunca o endereço exato).
function textoDoProjeto(p) {
  const partes = [
    p.titulo || '',
    p.descricao || '',
    (p.habilidades_necessarias || []).length
      ? 'Habilidades necessárias: ' + p.habilidades_necessarias.join(', ') : '',
    (p.recursos_necessarios || []).length
      ? 'Recursos necessários: ' + p.recursos_necessarios.join(', ') : '',
    [p.bairro, p.cidade, p.uf].filter(Boolean).join(', '),
  ];
  return partes.filter(Boolean).join('\n');
}

function hashTexto(texto) {
  return crypto.createHash('sha256').update(texto).digest('hex');
}

// Gera o vetor de um texto. taskType: 'RETRIEVAL_DOCUMENT' para
// projetos, 'RETRIEVAL_QUERY' para a frase de busca.
async function gerarEmbedding(texto, taskType) {
  if (!embeddingsDisponiveis() || !texto || !texto.trim()) return null;
  const modelo = (process.env.GEMINI_EMBEDDING_MODEL || '').trim() || MODELO_PADRAO;
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), 20000);
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(modelo) + ':embedContent?key=' +
        encodeURIComponent(process.env.GEMINI_API_KEY),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/' + modelo,
          content: { parts: [{ text: texto.slice(0, 8000) }] },
          taskType: taskType || 'RETRIEVAL_DOCUMENT',
          outputDimensionality: DIMENSOES,
        }),
        signal: controle.signal,
      }
    );
    if (!res.ok) {
      console.error('[embeddings] Gemini respondeu HTTP ' + res.status + ' (modelo ' + modelo + ')');
      return null;
    }
    const dados = await res.json();
    const valores = dados.embedding && dados.embedding.values;
    return Array.isArray(valores) && valores.length ? valores : null;
  } catch (e) {
    console.error('[embeddings] falha ao gerar vetor: ' + (e && e.message ? e.message : e));
    return null;
  } finally {
    clearTimeout(tempo);
  }
}

// Semelhança de cosseno entre dois vetores (-1 a 1; maior = mais afim).
function cosseno(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let produto = 0, normaA = 0, normaB = 0;
  for (let i = 0; i < a.length; i++) {
    produto += a[i] * b[i];
    normaA += a[i] * a[i];
    normaB += b[i] * b[i];
  }
  if (!normaA || !normaB) return 0;
  return produto / (Math.sqrt(normaA) * Math.sqrt(normaB));
}

// Garante o vetor do projeto no banco (gera se faltar ou se o texto
// mudou). Devolve o vetor ou null. Nunca lança.
async function garantirEmbeddingProjeto(db, projeto) {
  try {
    const texto = textoDoProjeto(projeto);
    const hash = hashTexto(texto);
    if (projeto.embedding && projeto.embedding_texto_hash === hash) {
      return projeto.embedding;
    }
    const vetor = await gerarEmbedding(texto, 'RETRIEVAL_DOCUMENT');
    if (!vetor) return null;
    await db.query(
      'UPDATE projetos SET embedding = $1, embedding_texto_hash = $2 WHERE id = $3',
      [JSON.stringify(vetor), hash, projeto.id]
    );
    projeto.embedding = vetor;
    projeto.embedding_texto_hash = hash;
    return vetor;
  } catch (e) {
    // Sem a migração (colunas ausentes) ou sem rede: busca textual segue.
    return null;
  }
}

module.exports = {
  embeddingsDisponiveis, textoDoProjeto, hashTexto,
  gerarEmbedding, cosseno, garantirEmbeddingProjeto,
};
