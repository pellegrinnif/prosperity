// Rotas de notificações in-app (15 dez 2026). Só os avisos do próprio
// usuário logado; sem a migração aplicada, devolve lista vazia.
const express = require('express');
const db = require('../db');
const { autenticar } = require('../auth');

const router = express.Router();

// GET /api/notificacoes — as 50 mais recentes + contador de não lidas.
router.get('/', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      `SELECT n.id, n.tipo, n.projeto_id, n.titulo, n.mensagem, n.lida,
              n.criado_em, p.titulo AS projeto_titulo
         FROM notificacoes n
         LEFT JOIN projetos p ON p.id = n.projeto_id
        WHERE n.usuario_id = $1
        ORDER BY n.criado_em DESC
        LIMIT 50`,
      [req.usuarioId]
    );
    const naoLidas = r.rows.filter((n) => !n.lida).length;
    return res.json({ notificacoes: r.rows, nao_lidas: naoLidas });
  } catch (err) {
    if (err.code === '42P01') return res.json({ notificacoes: [], nao_lidas: 0 });
    console.error('[notificacoes list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar os avisos.' });
  }
});

// GET /api/notificacoes/nao-lidas — só o contador (cabeçalho).
router.get('/nao-lidas', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      'SELECT COUNT(*)::int AS total FROM notificacoes WHERE usuario_id = $1 AND lida = FALSE',
      [req.usuarioId]
    );
    return res.json({ nao_lidas: r.rows[0].total });
  } catch (err) {
    if (err.code === '42P01') return res.json({ nao_lidas: 0 });
    console.error('[notificacoes count]', err.message);
    return res.status(500).json({ erro: 'Erro ao contar os avisos.' });
  }
});

// POST /api/notificacoes/:id/lida — marca uma como lida (só a própria).
router.post('/:id/lida', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      'UPDATE notificacoes SET lida = TRUE WHERE id = $1 AND usuario_id = $2 RETURNING id',
      [req.params.id, req.usuarioId]
    );
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Aviso não encontrado.' });
    return res.json({ ok: true });
  } catch (err) {
    if (err.code === '42P01') return res.json({ ok: true });
    console.error('[notificacoes read]', err.message);
    return res.status(500).json({ erro: 'Erro ao marcar o aviso como lido.' });
  }
});

// POST /api/notificacoes/lidas — marca todas como lidas.
router.post('/lidas', autenticar, async (req, res) => {
  try {
    await db.query(
      'UPDATE notificacoes SET lida = TRUE WHERE usuario_id = $1 AND lida = FALSE',
      [req.usuarioId]
    );
    return res.json({ ok: true });
  } catch (err) {
    if (err.code === '42P01') return res.json({ ok: true });
    console.error('[notificacoes read all]', err.message);
    return res.status(500).json({ erro: 'Erro ao marcar os avisos como lidos.' });
  }
});

module.exports = router;
