// Rotas de denúncias (UC06).
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { autenticar } = require('../auth');

const router = express.Router();

// POST /api/reports — cria uma denúncia.
// Se anonima=true, denunciante_id fica NULL e o IP NÃO é gravado.
router.post('/', autenticar, async (req, res) => {
  const { projeto_id, descricao, anonima } = req.body || {};
  if (!projeto_id || !descricao || !String(descricao).trim()) {
    return res.status(400).json({ erro: 'Projeto e descrição são obrigatórios.' });
  }
  try {
    const projeto = await db.query('SELECT id FROM projetos WHERE id = $1', [projeto_id]);
    if (projeto.rows.length === 0) {
      return res.status(404).json({ erro: 'Projeto não encontrado.' });
    }
    const ehAnonima = anonima === true;
    const agora = new Date().toISOString();
    // SHA-256 de (projeto_id + descricao + data).
    const hashAuditoria = crypto
      .createHash('sha256')
      .update(`${projeto_id}${descricao}${agora}`)
      .digest('hex');
    const r = await db.query(
      `INSERT INTO denuncias (projeto_id, denunciante_id, descricao, anonima, hash_auditoria)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, status`,
      [projeto_id, ehAnonima ? null : req.usuarioId, descricao, ehAnonima, hashAuditoria]
    );
    return res.status(201).json({ id: r.rows[0].id, status: r.rows[0].status });
  } catch (err) {
    console.error('[reports create]', err.message);
    return res.status(500).json({ erro: 'Erro ao registrar a denúncia.' });
  }
});

module.exports = router;
