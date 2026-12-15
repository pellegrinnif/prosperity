// Notificações dentro da plataforma (15 dez 2026, sugestão do Fernando
// nos testes sistêmicos): avisar o dono quando houver pedido de
// participação no projeto dele e avisar quem solicitou quando a
// participação for aprovada ou recusada. In-app apenas (lista +
// contador no cabeçalho); sem e-mail/push nesta etapa.
//
// Privacidade: cada aviso pertence a um único destinatário
// (usuario_id) e as rotas só devolvem os avisos de quem chama.
// Sem a migração db/migration-notificacoes.sql, criar aviso vira
// no-op silencioso — o evento principal nunca quebra por causa dele.

async function criarNotificacao(db, { usuarioId, tipo, projetoId, titulo, mensagem }) {
  if (!usuarioId || !titulo || !mensagem) return false;
  try {
    await db.query(
      `INSERT INTO notificacoes (usuario_id, tipo, projeto_id, titulo, mensagem)
       VALUES ($1,$2,$3,$4,$5)`,
      [usuarioId, tipo || 'geral', projetoId || null,
       String(titulo).slice(0, 200), String(mensagem).slice(0, 1000)]
    );
    return true;
  } catch (err) {
    if (err.code === '42P01') return false; // migração não aplicada
    console.error('[notificacoes] Falha ao criar aviso:', err.message);
    return false;
  }
}

module.exports = { criarNotificacao };
