// Rotas de projetos: lista, match por regra (1 km), criação, detalhe,
// participação, conquistas, chat e denúncias do projeto.
const express = require('express');
const db = require('../db');
const { autenticar } = require('../auth');
const { registrarAuditoria } = require('../audit');
const { enviarEmail } = require('../mailer');
const { normalizarLista, parseLista } = require('../utils/normalize');

const router = express.Router();

// Fórmula de Haversine em SQL (raio da Terra: 6371 km).
const HAVERSINE = `(6371 * acos(
  LEAST(1, GREATEST(-1,
    cos(radians($1)) * cos(radians(p.latitude)) *
    cos(radians(p.longitude) - radians($2)) +
    sin(radians($1)) * sin(radians(p.latitude))
  ))
))`;

async function buscarProjeto(id) {
  const r = await db.query(
    `SELECT p.*, u.nome AS dono_nome, u.habilidades AS dono_habilidades
     FROM projetos p JOIN usuarios u ON u.id = p.dono_id WHERE p.id = $1`,
    [id]
  );
  return r.rows[0] || null;
}

// O usuário é dono do projeto ou participante aprovado?
async function ehParticipanteOuDono(projetoId, usuarioId) {
  const r = await db.query(
    `SELECT 1 FROM projetos WHERE id = $1 AND dono_id = $2
     UNION
     SELECT 1 FROM participacoes WHERE projeto_id = $1 AND usuario_id = $2 AND status = 'aprovado'`,
    [projetoId, usuarioId]
  );
  return r.rows.length > 0;
}

// GET /api/projects — lista pública, só ativos; ?q= busca por título/descrição.
router.get('/', async (req, res) => {
  const q = (req.query.q || '').trim();
  try {
    let sql = `SELECT p.*, u.nome AS dono_nome FROM projetos p
               JOIN usuarios u ON u.id = p.dono_id
               WHERE p.status = 'ativo'`;
    const params = [];
    if (q) {
      params.push(`%${q}%`);
      sql += ` AND (p.titulo ILIKE $1 OR p.descricao ILIKE $1)`;
    }
    sql += ' ORDER BY p.criado_em DESC';
    const r = await db.query(sql, params);
    return res.json({ projetos: r.rows });
  } catch (err) {
    console.error('[projects list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar os projetos.' });
  }
});

// GET /api/projects/recommended — match por regra: habilidade/recurso em
// comum (colunas *_norm, operador &&) E distância de até 1 km.
router.get('/recommended', autenticar, async (req, res) => {
  try {
    const u = await db.query(
      `SELECT latitude, longitude, habilidades_norm, competencias_norm, recursos_norm
       FROM usuarios WHERE id = $1`,
      [req.usuarioId]
    );
    if (u.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const usuario = u.rows[0];

    const c = await db.query(
      "SELECT aceito FROM consentimentos_lgpd WHERE usuario_id = $1 AND tipo_consentimento = 'localizacao'",
      [req.usuarioId]
    );
    if (!c.rows.length || c.rows[0].aceito !== true) {
      return res.status(403).json({
        erro: 'Você não consentiu o uso da sua localização. Para ver projetos recomendados por proximidade, ative o consentimento de localização no seu perfil.',
      });
    }
    if (usuario.latitude === null || usuario.longitude === null) {
      return res.status(400).json({
        erro: 'Informe a sua localização (latitude e longitude) no perfil para ver projetos recomendados por proximidade.',
      });
    }

    const meusItens = [...usuario.habilidades_norm, ...usuario.recursos_norm];
    const r = await db.query(
      `SELECT p.*, u.nome AS dono_nome,
              ${HAVERSINE} AS distancia_km
       FROM projetos p JOIN usuarios u ON u.id = p.dono_id
       WHERE p.status = 'ativo'
         AND p.dono_id <> $3
         AND NOT EXISTS (
           SELECT 1 FROM participacoes pa
           WHERE pa.projeto_id = p.id AND pa.usuario_id = $3
             AND pa.status IN ('pendente','aprovado')
         )
         AND (p.habilidades_necessarias_norm && $4::text[]
              OR p.recursos_necessarios_norm && $4::text[])
         AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
         AND ${HAVERSINE} <= 1
       ORDER BY distancia_km ASC`,
      [usuario.latitude, usuario.longitude, req.usuarioId, meusItens]
    );

    const recomendados = r.rows.map((p) => {
      const emComum = [];
      const habComum = (p.habilidades_necessarias_norm || []).filter((h) =>
        (usuario.habilidades_norm || []).includes(h));
      const recComum = (p.recursos_necessarios_norm || []).filter((x) =>
        (usuario.recursos_norm || []).includes(x));
      // Mostra os nomes originais correspondentes, quando possível.
      const nomesHab = (p.habilidades_necessarias || []).filter((_, i) =>
        habComum.includes((p.habilidades_necessarias_norm || [])[i]));
      const nomesRec = (p.recursos_necessarios || []).filter((_, i) =>
        recComum.includes((p.recursos_necessarios_norm || [])[i]));
      emComum.push(...nomesHab, ...nomesRec);
      const distancia = Number(p.distancia_km);
      return {
        projeto: p,
        distancia_km: Number(distancia.toFixed(2)),
        motivo: `Este projeto foi recomendado porque corresponde às habilidades: ${emComum.join(', ')}`,
        itens_em_comum: emComum,
      };
    });
    return res.json({ recomendados });
  } catch (err) {
    console.error('[projects recommended]', err.message);
    return res.status(500).json({ erro: 'Erro ao buscar projetos recomendados.' });
  }
});

// GET /api/projects/mine — projetos que criei ou dos quais participo (aprovado).
router.get('/mine', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      `SELECT p.*, u.nome AS dono_nome, pa.status AS meu_status_participacao
       FROM projetos p
       JOIN usuarios u ON u.id = p.dono_id
       LEFT JOIN participacoes pa ON pa.projeto_id = p.id AND pa.usuario_id = $1
       WHERE p.dono_id = $1 OR (pa.status = 'aprovado')
       ORDER BY p.criado_em DESC`,
      [req.usuarioId]
    );
    return res.json({ projetos: r.rows });
  } catch (err) {
    console.error('[projects mine]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar os meus projetos.' });
  }
});

// POST /api/projects — cria um projeto; o dono é o usuário logado.
router.post('/', autenticar, async (req, res) => {
  const { titulo, descricao, localizacao_texto, latitude, longitude, habilidades_necessarias, recursos_necessarios } = req.body || {};
  if (!titulo || !descricao) {
    return res.status(400).json({ erro: 'Título e descrição são obrigatórios.' });
  }
  try {
    const hab = parseLista(habilidades_necessarias);
    const rec = parseLista(recursos_necessarios);
    const r = await db.query(
      `INSERT INTO projetos
         (titulo, descricao, dono_id, localizacao_texto, latitude, longitude,
          habilidades_necessarias, recursos_necessarios,
          habilidades_necessarias_norm, recursos_necessarios_norm)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        titulo, descricao, req.usuarioId,
        localizacao_texto || null,
        latitude === undefined || latitude === null || latitude === '' ? null : Number(latitude),
        longitude === undefined || longitude === null || longitude === '' ? null : Number(longitude),
        hab, rec, normalizarLista(hab), normalizarLista(rec),
      ]
    );
    return res.status(201).json({ projeto: r.rows[0] });
  } catch (err) {
    console.error('[projects create]', err.message);
    return res.status(500).json({ erro: 'Erro ao criar o projeto.' });
  }
});

// GET /api/projects/:id — detalhe público: projeto, dono, participantes
// aprovados, conquistas (ordem reversa) e contagem de participantes.
// As solicitações pendentes só são incluídas quando quem chama é o dono
// (token opcional: sem token, a resposta não as inclui).
router.get('/:id', async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    let solicitanteId = null;
    const cabecalho = req.headers.authorization || '';
    if (cabecalho.startsWith('Bearer ')) {
      try {
        const jwt = require('jsonwebtoken');
        solicitanteId = jwt.verify(cabecalho.slice(7), process.env.JWT_SECRET || 'segredo-padrao-inseguro').id;
      } catch (e) { /* token inválido: trata como visitante */ }
    }
    const ehDono = solicitanteId !== null && projeto.dono_id === solicitanteId;
    const participantes = await db.query(
      `SELECT u.id, u.nome, u.habilidades, u.recursos, pa.data_solicitacao
       FROM participacoes pa JOIN usuarios u ON u.id = pa.usuario_id
       WHERE pa.projeto_id = $1 AND pa.status = 'aprovado' ORDER BY u.nome`,
      [req.params.id]
    );
    const conquistas = await db.query(
      `SELECT c.*, u.nome AS autor_nome FROM conquistas c
       JOIN usuarios u ON u.id = c.usuario_registro_id
       WHERE c.projeto_id = $1 ORDER BY c.data_registro DESC`,
      [req.params.id]
    );
    let solicitacoes = { rows: [] };
    if (ehDono || solicitanteId !== null) {
      // O dono vê todas as pendentes; outro usuário logado vê só a sua.
      solicitacoes = await db.query(
        ehDono
          ? `SELECT pa.id, pa.status, pa.data_solicitacao, u.id AS usuario_id, u.nome, u.habilidades, u.recursos
             FROM participacoes pa JOIN usuarios u ON u.id = pa.usuario_id
             WHERE pa.projeto_id = $1 AND pa.status = 'pendente' ORDER BY pa.data_solicitacao`
          : `SELECT pa.id, pa.status, pa.data_solicitacao, u.id AS usuario_id, u.nome, u.habilidades, u.recursos
             FROM participacoes pa JOIN usuarios u ON u.id = pa.usuario_id
             WHERE pa.projeto_id = $1 AND pa.status = 'pendente' AND pa.usuario_id = $2`,
        ehDono ? [req.params.id] : [req.params.id, solicitanteId]
      );
    }
    return res.json({
      projeto,
      participantes: participantes.rows,
      total_participantes: participantes.rows.length,
      conquistas: conquistas.rows,
      solicitacoes_pendentes: solicitacoes.rows,
    });
  } catch (err) {
    console.error('[projects detail]', err.message);
    return res.status(500).json({ erro: 'Erro ao buscar o projeto.' });
  }
});

// PUT /api/projects/:id — só o dono edita (recalcula *_norm).
router.put('/:id', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode editá-lo.' });
    }
    const { titulo, descricao, localizacao_texto, latitude, longitude, habilidades_necessarias, recursos_necessarios } = req.body || {};
    const hab = habilidades_necessarias === undefined ? projeto.habilidades_necessarias : parseLista(habilidades_necessarias);
    const rec = recursos_necessarios === undefined ? projeto.recursos_necessarios : parseLista(recursos_necessarios);
    const r = await db.query(
      `UPDATE projetos SET titulo = $1, descricao = $2, localizacao_texto = $3,
         latitude = $4, longitude = $5,
         habilidades_necessarias = $6, recursos_necessarios = $7,
         habilidades_necessarias_norm = $8, recursos_necessarios_norm = $9,
         atualizado_em = now()
       WHERE id = $10 RETURNING *`,
      [
        titulo !== undefined ? titulo : projeto.titulo,
        descricao !== undefined ? descricao : projeto.descricao,
        localizacao_texto !== undefined ? localizacao_texto : projeto.localizacao_texto,
        latitude === undefined ? projeto.latitude : (latitude === null || latitude === '' ? null : Number(latitude)),
        longitude === undefined ? projeto.longitude : (longitude === null || longitude === '' ? null : Number(longitude)),
        hab, rec, normalizarLista(hab), normalizarLista(rec),
        req.params.id,
      ]
    );
    return res.json({ projeto: r.rows[0] });
  } catch (err) {
    console.error('[projects update]', err.message);
    return res.status(500).json({ erro: 'Erro ao atualizar o projeto.' });
  }
});

// DELETE /api/projects/:id — só o dono; encerra o projeto (não apaga).
router.delete('/:id', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode encerrá-lo.' });
    }
    const r = await db.query(
      "UPDATE projetos SET status = 'encerrado', atualizado_em = now() WHERE id = $1 RETURNING *",
      [req.params.id]
    );
    return res.json({ projeto: r.rows[0] });
  } catch (err) {
    console.error('[projects delete]', err.message);
    return res.status(500).json({ erro: 'Erro ao encerrar o projeto.' });
  }
});

// POST /api/projects/:id/participate — cria participação pendente.
router.post('/:id/participate', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id === req.usuarioId) {
      return res.status(409).json({ erro: 'Você é o dono deste projeto.' });
    }
    const existente = await db.query(
      'SELECT id, status FROM participacoes WHERE projeto_id = $1 AND usuario_id = $2',
      [req.params.id, req.usuarioId]
    );
    if (existente.rows.length > 0) {
      return res.status(409).json({ erro: 'Você já solicitou participação neste projeto.' });
    }
    const r = await db.query(
      `INSERT INTO participacoes (projeto_id, usuario_id) VALUES ($1,$2) RETURNING *`,
      [req.params.id, req.usuarioId]
    );
    const solicitante = await db.query('SELECT nome, email FROM usuarios WHERE id = $1', [req.usuarioId]);
    const dono = await db.query('SELECT nome, email FROM usuarios WHERE id = $1', [projeto.dono_id]);
    if (dono.rows.length) {
      await enviarEmail({
        para: dono.rows[0].email,
        assunto: `Nova solicitação de participação: ${projeto.titulo}`,
        texto: `Olá, ${dono.rows[0].nome}!\n\n${solicitante.rows[0].nome} solicitou participação no projeto "${projeto.titulo}".\nAcesse a Plataforma Prosperidade para aprovar ou recusar a solicitação.\n`,
      });
    }
    return res.status(201).json({ participacao: r.rows[0] });
  } catch (err) {
    console.error('[projects participate]', err.message);
    return res.status(500).json({ erro: 'Erro ao solicitar participação.' });
  }
});

async function decidirParticipacao(req, res, novoStatus) {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode decidir sobre solicitações.' });
    }
    const p = await db.query(
      'SELECT * FROM participacoes WHERE id = $1 AND projeto_id = $2',
      [req.params.participationId, req.params.id]
    );
    if (p.rows.length === 0) return res.status(404).json({ erro: 'Solicitação não encontrada.' });
    const r = await db.query(
      `UPDATE participacoes SET status = $1, data_aprovacao = now(), aprovado_por_id = $2
       WHERE id = $3 RETURNING *`,
      [novoStatus, req.usuarioId, req.params.participationId]
    );
    const solicitante = await db.query('SELECT nome, email FROM usuarios WHERE id = $1', [p.rows[0].usuario_id]);
    if (solicitante.rows.length) {
      const verbo = novoStatus === 'aprovado' ? 'aprovada' : 'recusada';
      await enviarEmail({
        para: solicitante.rows[0].email,
        assunto: `Sua participação no projeto "${projeto.titulo}" foi ${verbo}`,
        texto: `Olá, ${solicitante.rows[0].nome}!\n\nSua solicitação de participação no projeto "${projeto.titulo}" foi ${verbo} pelo dono do projeto.\n`,
      });
    }
    return res.json({ participacao: r.rows[0] });
  } catch (err) {
    console.error('[projects decide]', err.message);
    return res.status(500).json({ erro: 'Erro ao decidir sobre a solicitação.' });
  }
}

// POST /api/projects/:id/participations/:participationId/approve
router.post('/:id/participations/:participationId/approve', autenticar, (req, res) => decidirParticipacao(req, res, 'aprovado'));
// POST /api/projects/:id/participations/:participationId/reject
router.post('/:id/participations/:participationId/reject', autenticar, (req, res) => decidirParticipacao(req, res, 'recusado'));

// GET /api/projects/:id/achievements — ordem cronológica reversa.
router.get('/:id/achievements', async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    const r = await db.query(
      `SELECT c.*, u.nome AS autor_nome FROM conquistas c
       JOIN usuarios u ON u.id = c.usuario_registro_id
       WHERE c.projeto_id = $1 ORDER BY c.data_registro DESC`,
      [req.params.id]
    );
    return res.json({ conquistas: r.rows });
  } catch (err) {
    console.error('[achievements list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar as conquistas.' });
  }
});

// POST /api/projects/:id/achievements — só o dono; modo_registro='texto'.
router.post('/:id/achievements', autenticar, async (req, res) => {
  const { descricao } = req.body || {};
  if (!descricao || !String(descricao).trim()) {
    return res.status(400).json({ erro: 'A descrição da conquista é obrigatória.' });
  }
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode registrar conquistas.' });
    }
    const r = await db.query(
      `INSERT INTO conquistas (projeto_id, descricao, usuario_registro_id, modo_registro)
       VALUES ($1,$2,$3,'texto') RETURNING *`,
      [req.params.id, descricao, req.usuarioId]
    );
    return res.status(201).json({ conquista: r.rows[0] });
  } catch (err) {
    console.error('[achievements create]', err.message);
    return res.status(500).json({ erro: 'Erro ao registrar a conquista.' });
  }
});

// PUT /api/projects/:id/achievements/:achievementId — só o dono.
router.put('/:id/achievements/:achievementId', autenticar, async (req, res) => {
  const { descricao } = req.body || {};
  if (!descricao || !String(descricao).trim()) {
    return res.status(400).json({ erro: 'A descrição da conquista é obrigatória.' });
  }
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode editar conquistas.' });
    }
    const r = await db.query(
      `UPDATE conquistas SET descricao = $1, data_edicao = now()
       WHERE id = $2 AND projeto_id = $3 RETURNING *`,
      [descricao, req.params.achievementId, req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Conquista não encontrada.' });
    return res.json({ conquista: r.rows[0] });
  } catch (err) {
    console.error('[achievements update]', err.message);
    return res.status(500).json({ erro: 'Erro ao editar a conquista.' });
  }
});

// DELETE /api/projects/:id/achievements/:achievementId — só o dono; audita.
router.delete('/:id/achievements/:achievementId', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode remover conquistas.' });
    }
    const r = await db.query(
      'DELETE FROM conquistas WHERE id = $1 AND projeto_id = $2 RETURNING id',
      [req.params.achievementId, req.params.id]
    );
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Conquista não encontrada.' });
    await registrarAuditoria({
      tabela: 'conquistas', registroId: Number(req.params.achievementId),
      acao: 'remocao_conquista', usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: `Conquista removida do projeto ${req.params.id}.`,
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[achievements delete]', err.message);
    return res.status(500).json({ erro: 'Erro ao remover a conquista.' });
  }
});

// GET /api/projects/:id/messages — só dono e participantes aprovados.
router.get('/:id/messages', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (!(await ehParticipanteOuDono(req.params.id, req.usuarioId))) {
      return res.status(403).json({ erro: 'Somente o dono e os participantes do projeto podem ver o chat.' });
    }
    const r = await db.query(
      `SELECT m.*, u.nome AS autor_nome FROM chat_mensagens m
       JOIN usuarios u ON u.id = m.usuario_id
       WHERE m.projeto_id = $1 AND m.data_exclusao IS NULL
       ORDER BY m.data_envio ASC`,
      [req.params.id]
    );
    return res.json({ mensagens: r.rows });
  } catch (err) {
    console.error('[messages list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar as mensagens.' });
  }
});

// POST /api/projects/:id/messages — só dono e participantes aprovados.
router.post('/:id/messages', autenticar, async (req, res) => {
  const { conteudo } = req.body || {};
  if (!conteudo || !String(conteudo).trim()) {
    return res.status(400).json({ erro: 'A mensagem não pode estar vazia.' });
  }
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (!(await ehParticipanteOuDono(req.params.id, req.usuarioId))) {
      return res.status(403).json({ erro: 'Somente o dono e os participantes do projeto podem escrever no chat.' });
    }
    const r = await db.query(
      `INSERT INTO chat_mensagens (projeto_id, usuario_id, conteudo, tipo_midia)
       VALUES ($1,$2,$3,'texto') RETURNING *`,
      [req.params.id, req.usuarioId, conteudo]
    );
    return res.status(201).json({ mensagem: r.rows[0] });
  } catch (err) {
    console.error('[messages create]', err.message);
    return res.status(500).json({ erro: 'Erro ao enviar a mensagem.' });
  }
});

// DELETE /api/projects/:id/messages/:messageId — só o autor (soft delete).
router.delete('/:id/messages/:messageId', autenticar, async (req, res) => {
  try {
    const r = await db.query(
      `UPDATE chat_mensagens SET data_exclusao = now()
       WHERE id = $1 AND projeto_id = $2 AND usuario_id = $3 AND data_exclusao IS NULL
       RETURNING id`,
      [req.params.messageId, req.params.id, req.usuarioId]
    );
    if (r.rows.length === 0) {
      return res.status(404).json({ erro: 'Mensagem não encontrada ou você não é o autor.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('[messages delete]', err.message);
    return res.status(500).json({ erro: 'Erro ao apagar a mensagem.' });
  }
});

// GET /api/projects/:id/reports — só o dono; audita o acesso.
// Não expõe IP nem a identidade de denúncias anônimas.
router.get('/:id/reports', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (projeto.dono_id !== req.usuarioId) {
      return res.status(403).json({ erro: 'Somente o dono do projeto pode ver as denúncias.' });
    }
    const r = await db.query(
      `SELECT d.id, d.projeto_id, d.descricao, d.anonima, d.status, d.data_registro,
              CASE WHEN d.anonima THEN NULL ELSE u.nome END AS denunciante_nome
       FROM denuncias d LEFT JOIN usuarios u ON u.id = d.denunciante_id
       WHERE d.projeto_id = $1 ORDER BY d.data_registro DESC`,
      [req.params.id]
    );
    await registrarAuditoria({
      tabela: 'denuncias', registroId: Number(req.params.id), acao: 'acesso_denuncias',
      usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: `Dono acessou as denúncias do projeto ${req.params.id}.`,
    });
    return res.json({ denuncias: r.rows });
  } catch (err) {
    console.error('[reports list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar as denúncias.' });
  }
});

module.exports = router;
