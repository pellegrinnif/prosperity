// Rotas do usuário logado: perfil e consentimentos.
const express = require('express');
const db = require('../db');
const { autenticar } = require('../auth');
const { registrarAuditoria } = require('../audit');
const { normalizar, normalizarLista, parseLista, textoOriginal } = require('../utils/normalize');
const {
  listarClassificacoes,
  sincronizarClassificacoes,
  confirmarOuCorrigir,
} = require('../utils/cbo');
const { sincronizarCategorias, listarCategorias } = require('../utils/recursos');
const {
  sanitizarEndereco, salvarEndereco, localizacaoCurta,
  latitudeValida, longitudeValida,
} = require('../utils/endereco');

const router = express.Router();

const TIPOS_CONSENTIMENTO = [
  'termo_uso',
  'localizacao',
  'match_automatizado',
  'emails_notificacoes',
  'compartilhamento_terceiros',
];

// Junta duas listas de itens sem duplicar (comparação normalizada).
// Habilidades e competências viraram um campo único (12 dez 2026).
function juntarListas(...listas) {
  const vistos = new Set();
  const saida = [];
  for (const lista of listas) {
    for (const item of Array.isArray(lista) ? lista : []) {
      const texto = String(item).trim();
      if (!texto) continue;
      const norm = normalizar(texto);
      if (!norm || vistos.has(norm)) continue;
      vistos.add(norm);
      saida.push(texto);
    }
  }
  return saida;
}

// Aplica o campo único numa linha de usuário vinda do banco: junta
// competencias em habilidades e devolve competencias vazia (compatibilidade).
function aplicarCampoUnico(usuario) {
  usuario.habilidades = juntarListas(usuario.habilidades, usuario.competencias);
  usuario.competencias = [];
  return usuario;
}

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
    // Inclui o texto original do bloco único e o endereço estruturado
    // (13 dez 2026), para as caixas reabrirem com o que a pessoa salvou.
    // Variantes conforme as migrações aplicadas (42703 = coluna ausente).
    const base = `SELECT id, nome, email, telefone, localizacao_texto, latitude, longitude,
                habilidades, competencias, recursos,`;
    const fim = `idioma, ativo, criado_em, atualizado_em
         FROM usuarios WHERE id = $1`;
    let r = null;
    let ultimoErro = null;
    for (const meio of [
      'habilidades_texto, recursos_texto, endereco_texto, bairro, cidade, uf,',
      'habilidades_texto, recursos_texto,',
      'endereco_texto, bairro, cidade, uf,',
      '',
    ]) {
      try {
        r = await db.query(`${base} ${meio} ${fim}`, [req.usuarioId]);
        break;
      } catch (e) {
        if (e.code !== '42703') throw e;
        ultimoErro = e;
      }
    }
    if (!r) throw ultimoErro;
    if (r.rows[0]) {
      for (const campo of ['habilidades_texto', 'recursos_texto',
        'endereco_texto', 'bairro', 'cidade', 'uf']) {
        if (r.rows[0][campo] === undefined) r.rows[0][campo] = null;
      }
    }
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const usuario = aplicarCampoUnico(r.rows[0]);
    usuario.consentimentos = await buscarConsentimentos(req.usuarioId);
    // Classificações CBO (tabela criada pela migração db/migration-cbo.sql;
    // se a migração ainda não rodou, devolve lista vazia sem quebrar o perfil).
    try {
      usuario.classificacoes = await listarClassificacoes(db, req.usuarioId);
    } catch (e) {
      usuario.classificacoes = [];
    }
    // Categorias dos recursos (se a migração nova já rodou).
    try {
      usuario.categorias_recursos = await listarCategorias(db, { usuarioId: req.usuarioId });
    } catch (e) {
      usuario.categorias_recursos = [];
    }
    return res.json({ usuario });
  } catch (err) {
    console.error('[users/me]', err.message);
    return res.status(500).json({ erro: 'Erro ao buscar o perfil.' });
  }
});

// PUT /api/users/me — edita perfil (recalcula as colunas *_norm).
router.put('/me', autenticar, async (req, res) => {
  const { nome, telefone, localizacao_texto, latitude, longitude, habilidades, competencias, recursos, habilidades_texto, recursos_texto, endereco_texto, bairro, cidade, uf } = req.body || {};
  try {
    const atual = await db.query('SELECT * FROM usuarios WHERE id = $1', [req.usuarioId]);
    if (atual.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const u = atual.rows[0];

    // Campo único: se o cliente mandar habilidades e/ou competencias, os
    // dois são juntados (sem duplicar) e gravados em `habilidades`;
    // `competencias` é gravada vazia. Se nenhum dos dois vier, mantém a
    // lista atual já juntada.
    const hab = (habilidades === undefined && competencias === undefined)
      ? juntarListas(u.habilidades, u.competencias)
      : juntarListas(
          habilidades === undefined ? [] : parseLista(habilidades),
          competencias === undefined ? [] : parseLista(competencias)
        );
    const comp = [];
    const rec = recursos === undefined ? u.recursos : parseLista(recursos);
    // Texto original do bloco único: não enviado mantém o atual.
    const habTexto = habilidades_texto === undefined ? (u.habilidades_texto ?? null) : textoOriginal(habilidades_texto);
    const recTexto = recursos_texto === undefined ? (u.recursos_texto ?? null) : textoOriginal(recursos_texto);

    // Endereço estruturado (13 dez 2026): não enviado mantém o atual;
    // localizacao_texto é derivado dele quando não vem explicitamente.
    const endereco = sanitizarEndereco({ endereco_texto, bairro, cidade, uf });
    const valores = [
      nome !== undefined ? nome : u.nome,
      telefone !== undefined ? telefone : u.telefone,
      localizacao_texto !== undefined
        ? (localizacao_texto || localizacaoCurta(endereco || {}))
        : (endereco ? localizacaoCurta(endereco) : u.localizacao_texto),
      latitude === undefined ? u.latitude : latitudeValida(latitude),
      longitude === undefined ? u.longitude : longitudeValida(longitude),
      hab, comp, rec,
      normalizarLista(hab), normalizarLista(comp), normalizarLista(rec),
    ];
    let r;
    try {
      r = await db.query(
        `UPDATE usuarios SET
           nome = $1, telefone = $2, localizacao_texto = $3,
           latitude = $4, longitude = $5,
           habilidades = $6, competencias = $7, recursos = $8,
           habilidades_norm = $9, competencias_norm = $10, recursos_norm = $11,
           habilidades_texto = $12, recursos_texto = $13,
           atualizado_em = now()
         WHERE id = $14
         RETURNING id, nome, email, telefone, localizacao_texto, latitude, longitude,
                   habilidades, competencias, recursos, habilidades_texto, recursos_texto,
                   idioma, ativo, criado_em, atualizado_em`,
        [...valores, habTexto, recTexto, req.usuarioId]
      );
    } catch (err) {
      if (err.code !== '42703') throw err; // migração do texto original não aplicada
      r = await db.query(
        `UPDATE usuarios SET
           nome = $1, telefone = $2, localizacao_texto = $3,
           latitude = $4, longitude = $5,
           habilidades = $6, competencias = $7, recursos = $8,
           habilidades_norm = $9, competencias_norm = $10, recursos_norm = $11,
           atualizado_em = now()
         WHERE id = $12
         RETURNING id, nome, email, telefone, localizacao_texto, latitude, longitude,
                   habilidades, competencias, recursos, idioma, ativo, criado_em, atualizado_em`,
        [...valores, req.usuarioId]
      );
      if (r.rows[0]) { r.rows[0].habilidades_texto = null; r.rows[0].recursos_texto = null; }
    }
    const usuario = aplicarCampoUnico(r.rows[0]);
    // Endereço estruturado em colunas próprias; sem a migração, segue só
    // com o resumo e as coordenadas (salvarEndereco devolve false).
    if (endereco) {
      if (await salvarEndereco(db, 'usuarios', req.usuarioId, endereco)) {
        Object.assign(usuario, endereco);
      }
    } else {
      for (const campo of ['endereco_texto', 'bairro', 'cidade', 'uf']) {
        usuario[campo] = u[campo] ?? null;
      }
    }
    usuario.consentimentos = await buscarConsentimentos(req.usuarioId);
    // Classifica as habilidades pela CBO e os recursos por categoria
    // (mapa/dicionário + gancho de IA em segundo plano). Nunca quebra o
    // salvamento do perfil.
    usuario.classificacoes = await sincronizarClassificacoes(db, req.usuarioId, hab);
    usuario.categorias_recursos = await sincronizarCategorias(db, { usuarioId: req.usuarioId }, rec);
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
