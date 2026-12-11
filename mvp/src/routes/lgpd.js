// Rotas LGPD: exportação de dados e exclusão (anonimização) da conta.
const express = require('express');
const db = require('../db');
const { autenticar } = require('../auth');
const { registrarAuditoria } = require('../audit');

const router = express.Router();

// GET /api/lgpd/me/export — devolve todos os dados do usuário em JSON.
router.get('/me/export', autenticar, async (req, res) => {
  try {
    const usuario = await db.query(
      `SELECT id, nome, email, telefone, localizacao_texto, latitude, longitude,
              habilidades, competencias, recursos, idioma, ativo, criado_em, atualizado_em
       FROM usuarios WHERE id = $1`,
      [req.usuarioId]
    );
    if (usuario.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });

    const consentimentos = await db.query(
      'SELECT tipo_consentimento, aceito, data_consentimento, versao_politica FROM consentimentos_lgpd WHERE usuario_id = $1',
      [req.usuarioId]
    );
    const projetos = await db.query('SELECT * FROM projetos WHERE dono_id = $1 ORDER BY criado_em DESC', [req.usuarioId]);
    const participacoes = await db.query(
      `SELECT pa.*, p.titulo AS projeto_titulo FROM participacoes pa
       JOIN projetos p ON p.id = pa.projeto_id WHERE pa.usuario_id = $1 ORDER BY pa.data_solicitacao DESC`,
      [req.usuarioId]
    );
    const mensagens = await db.query(
      `SELECT m.*, p.titulo AS projeto_titulo FROM chat_mensagens m
       JOIN projetos p ON p.id = m.projeto_id
       WHERE m.usuario_id = $1 AND m.data_exclusao IS NULL ORDER BY m.data_envio DESC`,
      [req.usuarioId]
    );
    const conquistas = await db.query(
      `SELECT c.*, p.titulo AS projeto_titulo FROM conquistas c
       JOIN projetos p ON p.id = c.projeto_id
       WHERE c.usuario_registro_id = $1 ORDER BY c.data_registro DESC`,
      [req.usuarioId]
    );
    // Classificações CBO (se a migração db/migration-cbo.sql já rodou).
    let classificacoes = [];
    try {
      const r = await db.query(
        `SELECT id, origem_lista, texto_original, cbo_codigo, cbo_titulo,
                origem_classificacao, confirmado
         FROM classificacoes_cbo WHERE usuario_id = $1 ORDER BY origem_lista, texto_original`,
        [req.usuarioId]
      );
      classificacoes = r.rows;
    } catch (e) { /* migração ainda não aplicada: segue sem classificações */ }

    await registrarAuditoria({
      tabela: 'usuarios', registroId: req.usuarioId, acao: 'exportacao_dados',
      usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: 'Exportação de dados pessoais (LGPD).',
    });

    return res.json({
      exportado_em: new Date().toISOString(),
      usuario: usuario.rows[0],
      consentimentos: consentimentos.rows,
      projetos_criados: projetos.rows,
      participacoes: participacoes.rows,
      mensagens: mensagens.rows,
      conquistas_registradas: conquistas.rows,
      classificacoes_cbo: classificacoes,
    });
  } catch (err) {
    console.error('[lgpd export]', err.message);
    return res.status(500).json({ erro: 'Erro ao exportar os dados.' });
  }
});

// DELETE /api/lgpd/me — anonimiza a conta (não apaga registros de auditoria).
router.delete('/me', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      `UPDATE usuarios SET
         nome = 'Usuário removido',
         email = 'removido_' || $1 || '@anonimo.local',
         telefone = NULL,
         localizacao_texto = NULL,
         latitude = NULL,
         longitude = NULL,
         habilidades = '{}', competencias = '{}', recursos = '{}',
         habilidades_norm = '{}', competencias_norm = '{}', recursos_norm = '{}',
         ativo = FALSE,
         atualizado_em = now()
       WHERE id = $1 RETURNING id`,
      [req.usuarioId]
    );
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });

    // As classificações CBO são apagadas junto com as habilidades (se a
    // migração db/migration-cbo.sql já rodou).
    try {
      await db.query('DELETE FROM classificacoes_cbo WHERE usuario_id = $1', [req.usuarioId]);
    } catch (e) { /* migração ainda não aplicada: nada a apagar */ }

    await registrarAuditoria({
      tabela: 'usuarios', registroId: req.usuarioId, acao: 'exclusao_conta',
      usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: 'Conta anonimizada a pedido do titular (LGPD).',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[lgpd delete]', err.message);
    return res.status(500).json({ erro: 'Erro ao excluir a conta.' });
  }
});

module.exports = router;
