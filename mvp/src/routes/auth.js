// Rotas de autenticação: cadastro (com consentimentos LGPD) e login.
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { registrarAuditoria } = require('../audit');
const { normalizarLista, parseLista } = require('../utils/normalize');
const { sincronizarClassificacoes } = require('../utils/cbo');

const router = express.Router();

const TIPOS_CONSENTIMENTO = [
  'termo_uso',
  'localizacao',
  'match_automatizado',
  'emails_notificacoes',
  'compartilhamento_terceiros',
];

function gerarToken(usuarioId) {
  return jwt.sign({ id: usuarioId }, process.env.JWT_SECRET || 'segredo-padrao-inseguro', {
    expiresIn: '7d',
  });
}

// Formata o usuário para a resposta (nunca expõe senha_hash).
function usuarioPublico(row) {
  const { senha_hash, ...resto } = row;
  return resto;
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const {
    nome, email, senha, telefone, localizacao_texto, latitude, longitude,
    habilidades, competencias, recursos, consentimentos,
  } = req.body || {};

  if (!nome || !email || !senha) {
    return res.status(400).json({ erro: 'Nome, e-mail e senha são obrigatórios.' });
  }
  if (String(senha).length < 6) {
    return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
  }
  // O aceite do Termo de Uso é obrigatório para criar a conta.
  if (!consentimentos || consentimentos.termo_uso !== true) {
    return res.status(400).json({ erro: 'É necessário aceitar o Termo de Uso para criar a conta.' });
  }

  const ip = req.ip || null;
  try {
    const existente = await db.query('SELECT id FROM usuarios WHERE email = $1', [email]);
    if (existente.rows.length > 0) {
      return res.status(409).json({ erro: 'Já existe uma conta com este e-mail.' });
    }

    const hab = parseLista(habilidades);
    const comp = parseLista(competencias);
    const rec = parseLista(recursos);
    const senhaHash = await bcrypt.hash(String(senha), 10);

    const result = await db.query(
      `INSERT INTO usuarios
         (nome, email, telefone, senha_hash, localizacao_texto, latitude, longitude,
          habilidades, competencias, recursos,
          habilidades_norm, competencias_norm, recursos_norm)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      [
        nome, email, telefone || null, senhaHash,
        localizacao_texto || null,
        latitude === undefined || latitude === null || latitude === '' ? null : Number(latitude),
        longitude === undefined || longitude === null || longitude === '' ? null : Number(longitude),
        hab, comp, rec,
        normalizarLista(hab), normalizarLista(comp), normalizarLista(rec),
      ]
    );
    const usuario = result.rows[0];

    // Registra cada consentimento com IP e versão da política "1.0".
    for (const tipo of TIPOS_CONSENTIMENTO) {
      const aceito = consentimentos[tipo] === true;
      await db.query(
        `INSERT INTO consentimentos_lgpd (usuario_id, tipo_consentimento, aceito, ip_registro, versao_politica)
         VALUES ($1,$2,$3,$4,'1.0')`,
        [usuario.id, tipo, aceito, ip]
      );
    }

    await registrarAuditoria({
      tabela: 'usuarios', registroId: usuario.id, acao: 'cadastro',
      usuarioId: usuario.id, ip, detalhes: 'Cadastro de novo usuário.',
    });

    // Classifica as habilidades/competências pela CBO (mapa curado + gancho
    // de IA em segundo plano). Nunca quebra o cadastro.
    await sincronizarClassificacoes(db, usuario.id, hab, comp);

    return res.status(201).json({ token: gerarToken(usuario.id), usuario: usuarioPublico(usuario) });
  } catch (err) {
    console.error('[auth/register]', err.message);
    return res.status(500).json({ erro: 'Erro ao criar a conta. Tente novamente.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, senha } = req.body || {};
  if (!email || !senha) {
    return res.status(400).json({ erro: 'E-mail e senha são obrigatórios.' });
  }
  try {
    const result = await db.query('SELECT * FROM usuarios WHERE email = $1', [email]);
    const usuario = result.rows[0];
    if (!usuario || !usuario.ativo) {
      return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
    }
    const ok = await bcrypt.compare(String(senha), usuario.senha_hash);
    if (!ok) {
      return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
    }
    await registrarAuditoria({
      tabela: 'usuarios', registroId: usuario.id, acao: 'login',
      usuarioId: usuario.id, ip: req.ip || null, detalhes: 'Login realizado.',
    });
    return res.json({ token: gerarToken(usuario.id), usuario: usuarioPublico(usuario) });
  } catch (err) {
    console.error('[auth/login]', err.message);
    return res.status(500).json({ erro: 'Erro ao entrar. Tente novamente.' });
  }
});

module.exports = router;
