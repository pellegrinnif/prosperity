// Gera (ou atualiza) os vetores de busca inteligente de todos os
// projetos ativos que ainda não têm, ou cujo texto mudou.
// Uso, na pasta mvp/:  node scripts/gerar-embeddings.js
// Precisa da migração db/migration-embeddings.sql aplicada e da
// GEMINI_API_KEY no .env. Pode rodar de novo sem problema.
require('dotenv').config();
const db = require('../src/db');
const { garantirEmbeddingProjeto, embeddingsDisponiveis } = require('../src/utils/embeddings');

(async () => {
  if (!embeddingsDisponiveis()) {
    console.error('GEMINI_API_KEY não encontrada no .env — nada a fazer.');
    process.exit(1);
  }
  const r = await db.query(
    `SELECT id, titulo, descricao, habilidades_necessarias,
            recursos_necessarios, bairro, cidade, uf,
            embedding, embedding_texto_hash
     FROM projetos WHERE status = 'ativo' ORDER BY id`
  );
  let gerados = 0, jaTinham = 0, falhas = 0;
  for (const projeto of r.rows) {
    const antes = projeto.embedding_texto_hash;
    const vetor = await garantirEmbeddingProjeto(db, projeto);
    if (!vetor) { falhas++; console.log('falhou:', projeto.id, projeto.titulo); }
    else if (projeto.embedding_texto_hash === antes && antes) jaTinham++;
    else { gerados++; console.log('vetor gerado:', projeto.id, projeto.titulo); }
  }
  console.log(`Pronto: ${gerados} gerado(s), ${jaTinham} já estavam em dia, ${falhas} falha(s), de ${r.rows.length} projeto(s) ativo(s).`);
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
