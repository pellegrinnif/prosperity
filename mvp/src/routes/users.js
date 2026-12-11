// Rotas do usuário logado: perfil e consentimentos.
const express = require('express');
const db = require('../db');
const { autenticar } = require('../auth');
const { registrarAuditoria } = require('../audit');
const { normalizarLista, parseLista } = require('../utils/normalize');
const {
  listarClassificacoes,
  sincronizarClassificacoes,
  confirmarOuCorrigir,
} = require('../utils/cbo');

const router = express.Router();

const TIPOS_CONSENTIMENTO = [
  'termo_uso',
  'localizacao',
  'match_automatizado',
  'emails_notificacoes',
  'compartilhamento_terceiros',
];

async function buscarConsentimentos(usuarioId) {
  const r = await db.query(
    'SELECT tipo_consentimento, aceito, data_consentimento, versao_politica FROM consentimentos_lgpd WHERE usuario_id = $1 ORDER BY tipo_consentimento',
    [usuarioId]
  );
  return r.rows;
}

// GET /api/users/me — perfil sem senha_hash, com consentimentos.
router.get('/me', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      `SELECT id, nome, email, telefone, localizacao_texto, latitude, longitude,
              habilidades, competencias, recursos, idioma, ativo, criado_em, atualizado_em
       FROM usuarios WHERE id = $1`,
      [req.usuarioId]
    );
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const usuario = r.rows[0];
    usuario.consentimentos = await buscarConsentimentos(req.usuarioId);
    // Classificações CBO (tabela criada pela migração db/migration-cbo.sql;
    // se a migração ainda não rodou, devolve lista vazia sem quebrar o perfil).
    try {
      usuario.classificacoes = await listarClassificacoes(db, req.usuarioId);
    } catch (e) {
      usuario.classificacoes = [];
    }
    return res.json({ usuario });
  } catch (err) {
    console.error('[users/me]', err.message);
    return res.status(500).json({ erro: 'Erro ao buscar o perfil.' });
  }
});

// PUT /api/users/me — edita perfil (recalcula as colunas *_norm).
router.put('/me', autenticar, async (req, res) => {
  const { nome, telefone, localizacao_texto, latitude, longitude, habilidades, competencias, recursos } = req.body || {};
  try {
    const atual = await db.query('SELECT * FROM usuarios WHERE id = $1', [req.usuarioId]);
    if (atual.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const u = atual.rows[0];

    const hab = habilidades === undefined ? u.habilidades : parseLista(habilidades);
    const comp = competencias === undefined ? u.competencias : parseLista(competencias);
    const rec = recursos === undefined ? u.recursos : parseLista(recursos);

    const r = await db.query(
      `UPDATE usuarios SET
         nome = $1, telefone = $2, localizacao_texto = $3,
         latitude = $4, longitude = $5,
         habilidades = $6, competencias = $7, recursos = $8,
         habilidades_norm = $9, competencias_norm = $10, recursos_norm = $11,
         atualizado_em = now()
       WHERE id = $12
       RETURNING id, nome, email, telefone, localizacao_texto, latitude, longitude,
                 habilidades, competencias, recursos, idioma, ativo, criado_em, atualizado_em`,
      [
        nome !== undefined ? nome : u.nome,
        telefone !== undefined ? telefone : u.telefone,
        localizacao_texto !== undefined ? localizacao_texto : u.localizacao_texto,
        latitude === undefined ? u.latitude : (latitude === null || latitude === '' ? null : Number(latitude)),
        longitude === undefined ? u.longitude : (longitude === null || longitude === '' ? null : Number(longitude)),
        hab, comp, rec,
        normalizarLista(hab), normalizarLista(comp), normalizarLista(rec),
        req.usuarioId,
      ]
    );
    const usuario = r.rows[0];
    usuario.consentimentos = await buscarConsentimentos(req.usuarioId);
    // Classifica as habilidades/competências pela CBO (mapa curado + gancho
    // de IA em segundo plano). Nunca quebra o salvamento do perfil.
    usuario.classificacoes = await sincronizarClassificacoes(db, req.usuarioId, hab, comp);
    return res.json({ usuario });
  } catch (err) {
    console.error('[users/me PUT]', err.message);
    return res.status(500).json({ erro: 'Erro ao atualizar o perfil.' });
  }
});

// GET /api/users/me/cbo — classificações CBO do usuário logado.
router.get('/me/cbo', autenticar, async (req, res) => {
  try {
    const classificacoes = await listarClassificacoes(db, req.usuarioId);
    return res.json({ classificacoes });
  } catch (err) {
    console.error('[users/me/cbo]', err.message);
    return res.status(500).json({ erro: 'Erro ao buscar as classificações CBO.' });
  }
});

// PUT /api/users/me/cbo/:id — confirmar ou corrigir uma classificação.
// Corpo: { confirmado: true } só confirma; { cbo_codigo, cbo_titulo } corrige
// (origem vira 'manual'); { cbo_codigo: '' } remove o código.
router.put('/me/cbo/:id', autenticar, async (req, res) => {
  try {
    const linha = await confirmarOuCorrigir(db, req.usuarioId, req.params.id, req.body || {});
    if (!linha) return res.status(404).json({ erro: 'Classificação não encontrada.' });
    return res.json({ classificacao: linha });
  } catch (err) {
    if (err.message && err.message.startsWith('Código CBO inválido')) {
      return res.status(400).json({ erro: err.message });
    }
    console.error('[users/me/cbo PUT]', err.message);
    return res.status(500).json({ erro: 'Erro ao atualizar a classificação.' });
  }
});

// PUT /api/users/me/consentimentos — cria ou atualiza um consentimento.
router.put('/me/consentimentos', autenticar, async (req, res) => {
  const { tipo_consentimento, aceito } = req.body || {};
  if (!TIPOS_CONSENTIMENTO.includes(tipo_consentimento)) {
    return res.status(400).json({ erro: 'Tipo de consentimento inválido.' });
  }
  if (typeof aceito !== 'boolean') {
    return res.status(400).json({ erro: 'O campo "aceito" deve ser verdadeiro ou falso.' });
  }
  try {
    const r = await db.query(
      `INSERT INTO consentimentos_lgpd (usuario_id, tipo_consentimento, aceito, ip_registro, versao_politica)
       VALUES ($1,$2,$3,$4,'1.0')
       ON CONFLICT (usuario_id, tipo_consentimento)
       DO UPDATE SET aceito = EXCLUDED.aceito, data_consentimento = now(), ip_registro = EXCLUDED.ip_registro
       RETURNING tipo_consentimento, aceito, data_consentimento, versao_politica`,
      [req.usuarioId, tipo_consentimento, aceito, req.ip || null]
    );
    await registrarAuditoria({
      tabela: 'consentimentos_lgpd', registroId: req.usuarioId, acao: 'alteracao_consentimento',
      usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: `Consentimento ${tipo_consentimento} alterado para ${aceito}.`,
    });
    return res.json({ consentimento: r.rows[0] });
  } catch (err) {
    console.error('[users/consentimentos]', err.message);
    return res.status(500).json({ erro: 'Erro ao atualizar o consentimento.' });
  }
});

module.exports = router;
