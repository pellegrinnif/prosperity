// Registro de auditoria em logs_auditoria.
// Usado nas rotas indicadas pelo escopo (cadastro, login, consentimentos,
// acesso a denúncias, remoção de conquistas, exportação e exclusão LGPD).
// Nunca bloqueia a ação principal: se a gravação falhar, apenas registra
// o erro no log do servidor.
const db = require('./db');

async function registrarAuditoria({ tabela, registroId = null, acao, usuarioId = null, ip = null, detalhes = null }) {
  try {
    await db.query(
      `INSERT INTO logs_auditoria (tabela, registro_id, acao, usuario_id, ip, detalhes)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [tabela, registroId, acao, usuarioId, ip, detalhes]
    );
  } catch (err) {
    console.error('[auditoria] Falha ao gravar log:', err.message);
  }
}

module.exports = { registrarAuditoria };
