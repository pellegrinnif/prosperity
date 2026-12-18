// Rotas de projetos: lista, match graduado (1 km), criação (com imagem),
// detalhe, participação, conquistas, chat e denúncias do projeto.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { autenticar } = require('../auth');
const { registrarAuditoria } = require('../audit');
const { enviarEmail } = require('../mailer');
const { criarNotificacao } = require('../utils/notificacoes');
const { normalizarLista, parseLista, textoOriginal } = require('../utils/normalize');
const { sincronizarClassificacoesProjeto } = require('../utils/cbo');
const { sincronizarCategorias } = require('../utils/recursos');
const { pontuarMatch } = require('../utils/match');
const { gerarEmbedding, cosseno, garantirEmbeddingProjeto } = require('../utils/embeddings');
const {
  sanitizarEndereco, salvarEndereco, localizacaoCurta,
  latitudeValida, longitudeValida,
} = require('../utils/endereco');

const router = express.Router();

// ---- Imagem do projeto (upload local em uploads/) ----
// Uma imagem por projeto, JPG/PNG/WebP de até 5 MB, nome de arquivo
// aleatório. O caminho web ('/uploads/<arquivo>') fica em projetos.imagem_path;
// sem imagem, a tela mostra a imagem padrão (public/imagem-padrao.svg).
const PASTA_UPLOADS = path.join(__dirname, '..', '..', 'uploads');
fs.mkdirSync(PASTA_UPLOADS, { recursive: true });
const EXTENSOES_IMAGEM = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const uploadImagem = multer({
  storage: multer.diskStorage({
    destination: PASTA_UPLOADS,
    filename: (req, file, cb) => {
      const nome = crypto.randomBytes(16).toString('hex') + EXTENSOES_IMAGEM[file.mimetype];
      cb(null, nome);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (EXTENSOES_IMAGEM[file.mimetype]) return cb(null, true);
    const erro = new Error('A imagem do projeto precisa ser JPG, PNG ou WebP.');
    erro.status = 400;
    return cb(erro);
  },
}).single('imagem');

// Middleware de upload com mensagens claras em pt-BR. Em requisições que
// não são multipart (JSON comum), o multer simplesmente passa adiante.
function receberImagem(req, res, next) {
  uploadImagem(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ erro: 'A imagem é muito grande. O limite é 5 MB.' });
    }
    return res.status(err.status || 400).json({
      erro: err.message || 'Não consegui receber a imagem. Use um arquivo JPG, PNG ou WebP de até 5 MB.',
    });
  });
}

// Apaga o arquivo de uma imagem anterior (nunca quebra o fluxo).
function apagarArquivoImagem(imagemPath) {
  if (!imagemPath) return;
  const nome = path.basename(String(imagemPath));
  fs.unlink(path.join(PASTA_UPLOADS, nome), () => {});
}

// Nos formulários multipart, listas podem vir como JSON ("[\"a\",\"b\"]")
// ou como texto separado por vírgula/linha. Aceita os dois.
function parseListaFormulario(valor) {
  if (typeof valor === 'string' && valor.trim().startsWith('[')) {
    try { return parseLista(JSON.parse(valor)); } catch (e) { /* cai para o texto */ }
  }
  return parseLista(valor);
}

// Itens com a flag do match remoto (16 dez 2026): a tela envia objetos
// { texto, remoto } nos chips organizados; texto simples vira item
// presencial. Devolve a lista bruta para a classificação gravar a flag.
function parseItensFormulario(valor) {
  let lista = valor;
  if (typeof valor === 'string' && valor.trim().startsWith('[')) {
    try { lista = JSON.parse(valor); } catch (e) { lista = null; }
  }
  if (Array.isArray(lista)) return lista;
  return parseLista(valor);
}

// Tenta as consultas na ordem dada, pulando para a próxima quando uma
// coluna ainda não existe (42703: migração não aplicada). As colunas
// opcionais hoje são imagem_path e as do texto original do bloco único
// (habilidades_necessarias_texto/recursos_necessarios_texto, 13 dez 2026).
async function consultarComFallback(tentativas) {
  let ultimoErro = null;
  for (const { sql, params } of tentativas) {
    try {
      return await db.query(sql, params);
    } catch (err) {
      if (err.code !== '42703') throw err;
      ultimoErro = err;
    }
  }
  throw ultimoErro;
}

// Classifica habilidades (CBO) e recursos (categorias) do projeto.
// Nunca quebra criar/editar projeto (inclusive sem a migração nova).
async function classificarProjeto(projetoId, hab, rec) {
  // null = lado não enviado na edição: mantém classificações e flags.
  if (hab !== null && hab !== undefined) await sincronizarClassificacoesProjeto(db, projetoId, hab);
  if (rec !== null && rec !== undefined) await sincronizarCategorias(db, { projetoId }, rec);
}

// ---- Mídia do chat (imagem e mensagem de voz gravada) ----
// PRIVACIDADE: diferente da imagem pública do projeto, a mídia do chat
// fica em midia-chat/, pasta NUNCA servida estaticamente. O arquivo só é
// entregue pela rota autenticada GET /:id/messages/:messageId/media,
// para o dono e os participantes aprovados do projeto.
// Limites: imagem JPG/PNG/WebP até 15 MB (foto de câmera vai sem
// decodificar no aparelho, para não estourar a memória do celular);
// áudio (webm/ogg/mp4/m4a/mp3,
// formatos do MediaRecorder do navegador) até 10 MB e 3 minutos.
const PASTA_MIDIA_CHAT = path.join(__dirname, '..', '..', 'midia-chat');
fs.mkdirSync(PASTA_MIDIA_CHAT, { recursive: true });
const TIPOS_MIDIA_CHAT = {
  'image/jpeg': { tipo: 'imagem', extensao: '.jpg', limite: 15 * 1024 * 1024 },
  'image/png': { tipo: 'imagem', extensao: '.png', limite: 15 * 1024 * 1024 },
  'image/webp': { tipo: 'imagem', extensao: '.webp', limite: 15 * 1024 * 1024 },
  'audio/webm': { tipo: 'audio', extensao: '.webm', limite: 10 * 1024 * 1024 },
  'audio/ogg': { tipo: 'audio', extensao: '.ogg', limite: 10 * 1024 * 1024 },
  'audio/mp4': { tipo: 'audio', extensao: '.m4a', limite: 10 * 1024 * 1024 },
  'audio/x-m4a': { tipo: 'audio', extensao: '.m4a', limite: 10 * 1024 * 1024 },
  'audio/mpeg': { tipo: 'audio', extensao: '.mp3', limite: 10 * 1024 * 1024 },
};

const uploadMidiaChat = multer({
  storage: multer.diskStorage({
    destination: PASTA_MIDIA_CHAT,
    filename: (req, file, cb) => {
      // O MediaRecorder pode mandar o mime com codecs ("audio/webm;codecs=opus").
      const mimeBase = String(file.mimetype || '').split(';')[0].trim();
      const nome = crypto.randomBytes(16).toString('hex') + TIPOS_MIDIA_CHAT[mimeBase].extensao;
      cb(null, nome);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const mimeBase = String(file.mimetype || '').split(';')[0].trim();
    if (TIPOS_MIDIA_CHAT[mimeBase]) return cb(null, true);
    const erro = new Error('Tipo de arquivo não aceito no chat. Envie uma imagem (JPG, PNG ou WebP) ou uma mensagem de voz gravada aqui.');
    erro.status = 400;
    return cb(erro);
  },
}).single('arquivo');

function receberMidiaChat(req, res, next) {
  uploadMidiaChat(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ erro: 'O arquivo é muito grande. Imagem: até 15 MB. Mensagem de voz: até 10 MB e 3 minutos.' });
    }
    return res.status(err.status || 400).json({
      erro: err.message || 'Não consegui receber o arquivo. Tente de novo.',
    });
  });
}

// BIGINT (tamanho_bytes) volta como string do PostgreSQL; entrega número.
function mensagemPublica(m) {
  if (m && m.tamanho_bytes !== null && m.tamanho_bytes !== undefined) {
    m.tamanho_bytes = Number(m.tamanho_bytes);
  }
  return m;
}

function apagarArquivoMidiaChat(arquivoPath) {
  if (!arquivoPath) return;
  const nome = path.basename(String(arquivoPath));
  fs.unlink(path.join(PASTA_MIDIA_CHAT, nome), () => {});
}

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

// PRIVACIDADE (endereço com mapa, 13 dez 2026): o endereço exato do
// projeto só volta para o dono (para reabrir a edição). Lista pública,
// recomendados e detalhe para quem não é dono mostram só o resumo
// (localizacao_texto: bairro, cidade/UF) — nunca rua e número.
function semEnderecoExato(projeto) {
  if (projeto) {
    delete projeto.endereco_texto;
    delete projeto.embedding;
    delete projeto.embedding_texto_hash;
  }
  return projeto;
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
// Consultar projetos (17 dez 2026): lista geral com filtros — texto
// (título/descrição), UF, cidade, bairro e habilidade necessária.
// Recomendados é a porta de quem oferece; esta é a de quem procura.
router.get('/', async (req, res) => {
  const q = (req.query.q || '').trim();
  const uf = (req.query.uf || '').trim();
  const cidade = (req.query.cidade || '').trim();
  const bairro = (req.query.bairro || '').trim();
  const habilidade = (req.query.habilidade || '').trim();
  try {
    let sql = `SELECT p.*, u.nome AS dono_nome FROM projetos p
               JOIN usuarios u ON u.id = p.dono_id
               WHERE p.status = 'ativo'`;
    const params = [];
    const cond = (trecho, valor) => {
      params.push(valor);
      sql += trecho.replace('?', '$' + params.length);
    };
    // Com texto de busca, tentamos a busca por significado mais abaixo;
    // o filtro literal só entra se a IA não responder (fallback).
    if (uf) cond(' AND p.uf ILIKE ?', uf);
    if (cidade) cond(' AND p.cidade ILIKE ?', cidade);
    if (bairro) cond(' AND p.bairro ILIKE ?', bairro);
    if (habilidade) {
      cond(` AND EXISTS (SELECT 1 FROM unnest(COALESCE(p.habilidades_necessarias, '{}')) h
                         WHERE h ILIKE ?)`, `%${habilidade}%`);
    }
    sql += ' ORDER BY p.criado_em DESC';
    let r = await db.query(sql, params);
    let buscaInteligente = false;
    if (q) {
      const vetorBusca = await gerarEmbedding(q, 'RETRIEVAL_QUERY');
      if (vetorBusca) {
        buscaInteligente = true;
        const pontuados = [];
        for (const projeto of r.rows.slice(0, 200)) {
          const vetor = await garantirEmbeddingProjeto(db, projeto);
          pontuados.push({ projeto, afinidade: vetor ? cosseno(vetorBusca, vetor) : 0 });
        }
        pontuados.sort((a, b) => b.afinidade - a.afinidade);
        const melhor = pontuados.length ? pontuados[0].afinidade : 0;
        const corte = Math.max(0.45, melhor - 0.25);
        r = { rows: pontuados.filter((x) => x.afinidade >= corte)
          .map((x) => ({ ...x.projeto, afinidade: Number(x.afinidade.toFixed(3)) })) };
      } else {
        // Fallback literal: título ou descrição contendo o texto.
        const termo = q.toLowerCase();
        r = { rows: r.rows.filter((projeto) =>
          (projeto.titulo || '').toLowerCase().includes(termo) ||
          (projeto.descricao || '').toLowerCase().includes(termo)) };
      }
    }
    // Opções dos filtros, a partir dos projetos ativos (sem endereço exato).
    let opcoes = { ufs: [], cidades: [], bairros: [] };
    try {
      const o = await db.query(
        `SELECT DISTINCT uf, cidade, bairro FROM projetos
         WHERE status = 'ativo' AND (uf IS NOT NULL OR cidade IS NOT NULL)`
      );
      const unicos = (campo) => [...new Set(o.rows.map((x) => x[campo]).filter(Boolean))].sort();
      opcoes = { ufs: unicos('uf'), cidades: unicos('cidade'), bairros: unicos('bairro') };
    } catch (e) { /* sem migração de endereço, filtros de lugar ficam vazios */ }
    return res.json({ projetos: r.rows.map((p) => { const limpo = semEnderecoExato(p); if (p.afinidade !== undefined) limpo.afinidade = p.afinidade; return limpo; }), opcoes, busca_inteligente: buscaInteligente });
  } catch (err) {
    console.error('[projects list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar os projetos.' });
  }
});

// GET /api/projects/recommended — match graduado (12 dez 2026): projetos
// ativos a até 1 km, ordenados por score (depois por distância). O score
// combina CBO (exato > família > subgrupo), palavra-chave e categoria de
// recurso — ver utils/match.js. Sem as tabelas da migração nova, o match
// continua funcionando só por palavra-chave (colunas *_norm).
router.get('/recommended', autenticar, async (req, res) => {
  try {
    const u = await db.query(
      `SELECT latitude, longitude, habilidades, competencias, recursos,
              habilidades_norm, competencias_norm, recursos_norm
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

    // Candidatos: ativos, de outra pessoa, sem participação minha, a até
    // 1 km — ou com algum item necessário marcado remoto (match remoto,
    // 16 dez 2026), sem filtro de distância para esses. Sem a migração
    // do match remoto, a segunda consulta falha e vale só o raio de 1 km.
    const baseCandidatos = `
       FROM projetos p JOIN usuarios u ON u.id = p.dono_id
       WHERE p.status = 'ativo'
         AND p.dono_id <> $3
         AND NOT EXISTS (
           SELECT 1 FROM participacoes pa
           WHERE pa.projeto_id = p.id AND pa.usuario_id = $3
             AND pa.status IN ('pendente','aprovado')
         )`;
    let r;
    try {
      r = await db.query(
        `SELECT p.*, u.nome AS dono_nome,
                CASE WHEN p.latitude IS NOT NULL AND p.longitude IS NOT NULL
                     THEN ${HAVERSINE} ELSE NULL END AS distancia_km
         ${baseCandidatos}
           AND (
             (p.latitude IS NOT NULL AND p.longitude IS NOT NULL AND ${HAVERSINE} <= 1)
             OR EXISTS (SELECT 1 FROM classificacoes_cbo_projeto c
                        WHERE c.projeto_id = p.id AND c.remoto)
             OR EXISTS (SELECT 1 FROM categorias_recursos cr
                        WHERE cr.projeto_id = p.id AND cr.remoto)
           )`,
        [usuario.latitude, usuario.longitude, req.usuarioId]
      );
    } catch (e) {
      if (e.code !== '42703' && e.code !== '42P01') throw e;
      r = await db.query(
        `SELECT p.*, u.nome AS dono_nome, ${HAVERSINE} AS distancia_km
         ${baseCandidatos}
           AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
           AND ${HAVERSINE} <= 1`,
        [usuario.latitude, usuario.longitude, req.usuarioId]
      );
    }
    const candidatos = r.rows;
    if (candidatos.length === 0) return res.json({ recomendados: [] });
    const idsCandidatos = candidatos.map((p) => p.id);

    // Itens classificados (CBO/categorias). Se a migração nova ainda não
    // rodou, usa as listas *_norm das próprias tabelas (match por palavra).
    let minhasHabilidades = null;
    let meusRecursos = null;
    let habPorProjeto = new Map();
    let recPorProjeto = new Map();
    try {
      const [minhasClass, minhasCat, classProjetos, catProjetos] = await Promise.all([
        db.query(
          `SELECT texto_original, texto_norm, cbo_codigo, cbo_titulo
           FROM classificacoes_cbo WHERE usuario_id = $1`,
          [req.usuarioId]
        ),
        db.query(
          `SELECT texto_original, texto_norm, categoria
           FROM categorias_recursos WHERE usuario_id = $1`,
          [req.usuarioId]
        ),
        db.query(
          `SELECT projeto_id, texto_original, texto_norm, cbo_codigo, cbo_titulo, remoto
           FROM classificacoes_cbo_projeto WHERE projeto_id = ANY($1::int[])`,
          [idsCandidatos]
        ).catch((e) => {
          if (e.code !== '42703') throw e;
          return db.query(
            `SELECT projeto_id, texto_original, texto_norm, cbo_codigo, cbo_titulo
             FROM classificacoes_cbo_projeto WHERE projeto_id = ANY($1::int[])`,
            [idsCandidatos]
          );
        }),
        db.query(
          `SELECT projeto_id, texto_original, texto_norm, categoria, remoto
           FROM categorias_recursos WHERE projeto_id = ANY($1::int[])`,
          [idsCandidatos]
        ).catch((e) => {
          if (e.code !== '42703') throw e;
          return db.query(
            `SELECT projeto_id, texto_original, texto_norm, categoria
             FROM categorias_recursos WHERE projeto_id = ANY($1::int[])`,
            [idsCandidatos]
          );
        }),
      ]);
      minhasHabilidades = minhasClass.rows;
      meusRecursos = minhasCat.rows;
      for (const linha of classProjetos.rows) {
        if (!habPorProjeto.has(linha.projeto_id)) habPorProjeto.set(linha.projeto_id, []);
        habPorProjeto.get(linha.projeto_id).push(linha);
      }
      for (const linha of catProjetos.rows) {
        if (!recPorProjeto.has(linha.projeto_id)) recPorProjeto.set(linha.projeto_id, []);
        recPorProjeto.get(linha.projeto_id).push(linha);
      }
    } catch (e) {
      minhasHabilidades = null; // migração nova ainda não aplicada
    }

    // Sem classificações gravadas (migração pendente ou perfil antigo sem
    // salvamento recente), monta os itens a partir das listas do cadastro.
    if (!minhasHabilidades || minhasHabilidades.length === 0) {
      const textos = [...(usuario.habilidades || []), ...(usuario.competencias || [])];
      const normas = [...(usuario.habilidades_norm || []), ...(usuario.competencias_norm || [])];
      minhasHabilidades = textos.map((texto, i) => ({
        texto_original: texto, texto_norm: normas[i] || null, cbo_codigo: null,
      }));
    }
    if (!meusRecursos || meusRecursos.length === 0) {
      meusRecursos = (usuario.recursos || []).map((texto, i) => ({
        texto_original: texto, texto_norm: (usuario.recursos_norm || [])[i] || null, categoria: null,
      }));
    }

    const recomendados = candidatos
      .map((p) => {
        const habProjeto = habPorProjeto.get(p.id) && habPorProjeto.get(p.id).length
          ? habPorProjeto.get(p.id)
          : (p.habilidades_necessarias || []).map((texto, i) => ({
              texto_original: texto,
              texto_norm: (p.habilidades_necessarias_norm || [])[i] || null,
              cbo_codigo: null,
            }));
        const recProjeto = recPorProjeto.get(p.id) && recPorProjeto.get(p.id).length
          ? recPorProjeto.get(p.id)
          : (p.recursos_necessarios || []).map((texto, i) => ({
              texto_original: texto,
              texto_norm: (p.recursos_necessarios_norm || [])[i] || null,
              categoria: null,
            }));
        const { score, motivo, itens_em_comum, itens_remotos_em_comum, tem_correspondencia_forte } = pontuarMatch(
          { habilidades: minhasHabilidades, recursos: meusRecursos },
          { habilidades: habProjeto, recursos: recProjeto }
        );
        const distancia = p.distancia_km === null || p.distancia_km === undefined
          ? null : Number(p.distancia_km);
        const local = distancia !== null && distancia <= 1;
        return {
          projeto: semEnderecoExato(p),
          distancia_km: distancia === null ? null : Number(distancia.toFixed(2)),
          score,
          motivo,
          itens_em_comum,
          itens_remotos_em_comum,
          _forte: tem_correspondencia_forte,
          // À distância: entrou pelo item remoto, fora do raio de 1 km.
          a_distancia: !local && itens_remotos_em_comum.length > 0,
          _local: local,
        };
      })
      // Projeto distante só aparece se algum par casado é remoto;
      // match apenas presencial fora do raio não entra.
      .filter((r) => r._forte && (r._local || r.itens_remotos_em_comum.length > 0))
      .sort((a, b) => b.score - a.score
        || Number(b._local) - Number(a._local)
        || (a.distancia_km ?? Infinity) - (b.distancia_km ?? Infinity))
      .map(({ _local, _forte, ...resto }) => resto);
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
// Aceita JSON ou multipart/form-data com o campo de arquivo "imagem"
// (JPG/PNG/WebP até 5 MB). Nos dois casos classifica habilidades (CBO) e
// recursos (categorias) para o match graduado.
router.post('/', autenticar, receberImagem, async (req, res) => {
  const { titulo, descricao, localizacao_texto, latitude, longitude, habilidades_necessarias, recursos_necessarios, habilidades_necessarias_texto, recursos_necessarios_texto, endereco_texto, bairro, cidade, uf, contato_interessados } = req.body || {};
  if (!titulo || !descricao) {
    if (req.file) apagarArquivoImagem(req.file.filename);
    return res.status(400).json({ erro: 'Título e descrição são obrigatórios.' });
  }
  const imagemPath = req.file ? '/uploads/' + req.file.filename : null;
  try {
    const hab = parseListaFormulario(habilidades_necessarias);
    const rec = parseListaFormulario(recursos_necessarios);
    const habTexto = textoOriginal(habilidades_necessarias_texto) ?? null;
    const recTexto = textoOriginal(recursos_necessarios_texto) ?? null;
    // Endereço estruturado (13 dez 2026); localizacao_texto é o resumo
    // público e é derivado do estruturado quando não vem.
    const endereco = sanitizarEndereco({ endereco_texto, bairro, cidade, uf });
    const valores = [
      titulo, descricao, req.usuarioId,
      localizacao_texto || localizacaoCurta(endereco || {}) || null,
      latitudeValida(latitude),
      longitudeValida(longitude),
      hab, rec, normalizarLista(hab), normalizarLista(rec),
    ];
    const base = `INSERT INTO projetos
           (titulo, descricao, dono_id, localizacao_texto, latitude, longitude,
            habilidades_necessarias, recursos_necessarios,
            habilidades_necessarias_norm, recursos_necessarios_norm`;
    // Variantes conforme as migrações aplicadas (imagem e/ou texto
    // original); sem as colunas, cria o projeto só com os itens.
    const r = await consultarComFallback([
      { sql: `${base}, imagem_path, habilidades_necessarias_texto, recursos_necessarios_texto)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        params: [...valores, imagemPath, habTexto, recTexto] },
      { sql: `${base}, imagem_path)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        params: [...valores, imagemPath] },
      { sql: `${base}, habilidades_necessarias_texto, recursos_necessarios_texto)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        params: [...valores, habTexto, recTexto] },
      { sql: `${base})
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        params: valores },
    ]);
    const projeto = r.rows[0];
    if (endereco && await salvarEndereco(db, 'projetos', projeto.id, endereco)) {
      Object.assign(projeto, endereco);
    }
    if (imagemPath && !projeto.imagem_path) apagarArquivoImagem(imagemPath);
    await classificarProjeto(projeto.id, parseItensFormulario(habilidades_necessarias), parseItensFormulario(recursos_necessarios));
    if (contato_interessados) {
      try {
        await db.query('UPDATE projetos SET contato_interessados = $1 WHERE id = $2',
          [String(contato_interessados).slice(0, 300), projeto.id]);
        projeto.contato_interessados = String(contato_interessados).slice(0, 300);
      } catch (e) { /* migração do contato ainda não aplicada */ }
    }
    garantirEmbeddingProjeto(db, projeto).catch(() => {});
    return res.status(201).json({ projeto });
  } catch (err) {
    apagarArquivoImagem(imagemPath);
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
    // Classificações CBO/categorias do projeto (se a migração nova rodou).
    let classificacoesProjeto = [];
    let categoriasProjeto = [];
    try {
      const [cp, cat] = await Promise.all([
        db.query(
          `SELECT texto_original, cbo_codigo, cbo_titulo, origem_classificacao, remoto
           FROM classificacoes_cbo_projeto WHERE projeto_id = $1 ORDER BY texto_original`,
          [req.params.id]
        ).catch((e) => {
          if (e.code !== '42703') throw e;
          return db.query(
            `SELECT texto_original, cbo_codigo, cbo_titulo, origem_classificacao
             FROM classificacoes_cbo_projeto WHERE projeto_id = $1 ORDER BY texto_original`,
            [req.params.id]
          );
        }),
        db.query(
          `SELECT texto_original, categoria, origem, remoto
           FROM categorias_recursos WHERE projeto_id = $1 ORDER BY texto_original`,
          [req.params.id]
        ).catch((e) => {
          if (e.code !== '42703') throw e;
          return db.query(
            `SELECT texto_original, categoria, origem
             FROM categorias_recursos WHERE projeto_id = $1 ORDER BY texto_original`,
            [req.params.id]
          );
        }),
      ]);
      classificacoesProjeto = cp.rows;
      categoriasProjeto = cat.rows;
    } catch (e) { /* migração nova ainda não aplicada */ }
    if (!ehDono) semEnderecoExato(projeto);
    return res.json({
      projeto,
      classificacoes_cbo: classificacoesProjeto,
      categorias_recursos: categoriasProjeto,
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

// PUT /api/projects/:id — só o dono edita título, descrição, habilidades
// e recursos necessários (recalcula *_norm e reclassifica CBO/categorias
// como na criação). As alterações valem para novos matches; participações
// existentes não são tocadas — quem já participa continua participando.
// Aceita JSON ou multipart com "imagem" (troca a imagem, apagando a
// anterior) e o campo imagem_remover=true (remove a imagem atual).
router.put('/:id', autenticar, receberImagem, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) {
      if (req.file) apagarArquivoImagem(req.file.filename);
      return res.status(404).json({ erro: 'Projeto não encontrado.' });
    }
    if (projeto.dono_id !== req.usuarioId) {
      if (req.file) apagarArquivoImagem(req.file.filename);
      return res.status(403).json({ erro: 'Somente o dono do projeto pode editá-lo.' });
    }
    const { titulo, descricao, localizacao_texto, latitude, longitude, habilidades_necessarias, recursos_necessarios, habilidades_necessarias_texto, recursos_necessarios_texto, imagem_remover, endereco_texto, bairro, cidade, uf } = req.body || {};
    // Mesma validação da criação: título e descrição não podem ficar vazios.
    if ((titulo !== undefined && !String(titulo).trim()) ||
        (descricao !== undefined && !String(descricao).trim())) {
      if (req.file) apagarArquivoImagem(req.file.filename);
      return res.status(400).json({ erro: 'Título e descrição são obrigatórios.' });
    }
    const hab = habilidades_necessarias === undefined ? projeto.habilidades_necessarias : parseListaFormulario(habilidades_necessarias);
    const rec = recursos_necessarios === undefined ? projeto.recursos_necessarios : parseListaFormulario(recursos_necessarios);
    // Texto original do bloco único: não enviado mantém o atual.
    const habTexto = habilidades_necessarias_texto === undefined
      ? (projeto.habilidades_necessarias_texto ?? null)
      : textoOriginal(habilidades_necessarias_texto);
    const recTexto = recursos_necessarios_texto === undefined
      ? (projeto.recursos_necessarios_texto ?? null)
      : textoOriginal(recursos_necessarios_texto);
    const removerImagem = imagem_remover === true || imagem_remover === 'true';
    const novaImagem = req.file ? '/uploads/' + req.file.filename : null;
    const imagemFinal = novaImagem || (removerImagem ? null : projeto.imagem_path || null);
    // Endereço estruturado (13 dez 2026): não enviado mantém o atual.
    const endereco = sanitizarEndereco({ endereco_texto, bairro, cidade, uf });
    const valores = [
      titulo !== undefined ? String(titulo).trim() : projeto.titulo,
      descricao !== undefined ? String(descricao).trim() : projeto.descricao,
      localizacao_texto !== undefined
        ? (localizacao_texto || localizacaoCurta(endereco || {}))
        : (endereco ? localizacaoCurta(endereco) : projeto.localizacao_texto),
      latitude === undefined ? projeto.latitude : latitudeValida(latitude),
      longitude === undefined ? projeto.longitude : longitudeValida(longitude),
      hab, rec, normalizarLista(hab), normalizarLista(rec),
    ];
    const base = `UPDATE projetos SET titulo = $1, descricao = $2, localizacao_texto = $3,
           latitude = $4, longitude = $5,
           habilidades_necessarias = $6, recursos_necessarios = $7,
           habilidades_necessarias_norm = $8, recursos_necessarios_norm = $9`;
    // Variantes conforme as migrações aplicadas (imagem e/ou texto original).
    const r = await consultarComFallback([
      { sql: `${base}, imagem_path = $10,
           habilidades_necessarias_texto = $11, recursos_necessarios_texto = $12,
           atualizado_em = now()
         WHERE id = $13 RETURNING *`,
        params: [...valores, imagemFinal, habTexto, recTexto, req.params.id] },
      { sql: `${base}, imagem_path = $10, atualizado_em = now()
         WHERE id = $11 RETURNING *`,
        params: [...valores, imagemFinal, req.params.id] },
      { sql: `${base},
           habilidades_necessarias_texto = $10, recursos_necessarios_texto = $11,
           atualizado_em = now()
         WHERE id = $12 RETURNING *`,
        params: [...valores, habTexto, recTexto, req.params.id] },
      { sql: `${base}, atualizado_em = now()
         WHERE id = $10 RETURNING *`,
        params: [...valores, req.params.id] },
    ]);
    const atualizado = r.rows[0];
    if (endereco) {
      if (await salvarEndereco(db, 'projetos', atualizado.id, endereco)) {
        Object.assign(atualizado, endereco);
      }
    } else {
      for (const campo of ['endereco_texto', 'bairro', 'cidade', 'uf']) {
        atualizado[campo] = projeto[campo] ?? null;
      }
    }
    if (novaImagem && atualizado.imagem_path !== novaImagem) apagarArquivoImagem(novaImagem);
    // Imagem trocada ou removida: apaga o arquivo anterior.
    if ((novaImagem || removerImagem) && projeto.imagem_path && projeto.imagem_path !== imagemFinal) {
      apagarArquivoImagem(projeto.imagem_path);
    }
    await classificarProjeto(
      atualizado.id,
      habilidades_necessarias === undefined ? null : parseItensFormulario(habilidades_necessarias),
      recursos_necessarios === undefined ? null : parseItensFormulario(recursos_necessarios)
    );
    garantirEmbeddingProjeto(db, atualizado).catch(() => {});
    return res.json({ projeto: atualizado });
  } catch (err) {
    if (req.file) apagarArquivoImagem(req.file.filename);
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
    await criarNotificacao(db, {
      usuarioId: projeto.dono_id,
      tipo: 'pedido_participacao',
      projetoId: projeto.id,
      titulo: 'Novo pedido de participação',
      mensagem: `${solicitante.rows[0].nome} pediu para participar do projeto "${projeto.titulo}". Abra o projeto para aprovar ou recusar.`,
    });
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
    if (p.rows[0].status !== 'pendente') {
      return res.status(409).json({ erro: 'Esta solicitação já foi decidida.' });
    }
    const r = await db.query(
      `UPDATE participacoes SET status = $1, data_aprovacao = now(), aprovado_por_id = $2
       WHERE id = $3 RETURNING *`,
      [novoStatus, req.usuarioId, req.params.participationId]
    );
    const solicitante = await db.query('SELECT nome, email FROM usuarios WHERE id = $1', [p.rows[0].usuario_id]);
    await criarNotificacao(db, {
      usuarioId: p.rows[0].usuario_id,
      tipo: novoStatus === 'aprovado' ? 'participacao_aprovada' : 'participacao_recusada',
      projetoId: projeto.id,
      titulo: novoStatus === 'aprovado' ? 'Participação aprovada 🎉' : 'Participação recusada',
      mensagem: novoStatus === 'aprovado'
        ? `Você agora faz parte do projeto "${projeto.titulo}". Abra o projeto para conversar com a turma.`
        : `Sua solicitação de participação no projeto "${projeto.titulo}" foi recusada pelo dono do projeto.`,
    });
    if (solicitante.rows.length) {
      const verbo = novoStatus === 'aprovado' ? 'aprovada' : 'recusada';
      await enviarEmail({
        para: solicitante.rows[0].email,
        assunto: `Sua participação no projeto "${projeto.titulo}" foi ${verbo}`,
        texto: `Olá, ${solicitante.rows[0].nome}!\n\nSua solicitação de participação no projeto "${projeto.titulo}" foi ${verbo} pelo dono do projeto.\n`,
      });
    }
    // Nome junto para a tela mostrar "<nome> agora faz parte do projeto".
    return res.json({
      participacao: { ...r.rows[0], nome: solicitante.rows[0] ? solicitante.rows[0].nome : null },
    });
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
    return res.json({ mensagens: r.rows.map(mensagemPublica) });
  } catch (err) {
    console.error('[messages list]', err.message);
    return res.status(500).json({ erro: 'Erro ao listar as mensagens.' });
  }
});

// POST /api/projects/:id/messages — só dono e participantes aprovados.
// Texto (JSON { conteudo }) ou mídia (multipart com o campo de arquivo
// "arquivo": imagem ou mensagem de voz; "conteudo" vira legenda opcional
// e "duracao_seg" guarda a duração do áudio, até 3 minutos).
router.post('/:id/messages', autenticar, receberMidiaChat, async (req, res) => {
  const { conteudo, duracao_seg } = req.body || {};
  const arquivo = req.file || null;
  const mimeBase = arquivo ? String(arquivo.mimetype || '').split(';')[0].trim() : null;
  const infoTipo = arquivo ? TIPOS_MIDIA_CHAT[mimeBase] : null;
  try {
    if (!arquivo && (!conteudo || !String(conteudo).trim())) {
      return res.status(400).json({ erro: 'A mensagem não pode estar vazia.' });
    }
    if (arquivo && arquivo.size > infoTipo.limite) {
      apagarArquivoMidiaChat(arquivo.filename);
      return res.status(400).json({
        erro: infoTipo.tipo === 'imagem'
          ? 'A imagem é muito grande. O limite é 15 MB.'
          : 'A mensagem de voz é muito grande. O limite é 10 MB e 3 minutos.',
      });
    }
    let duracao = null;
    if (arquivo && infoTipo.tipo === 'audio' && duracao_seg !== undefined && duracao_seg !== '') {
      duracao = Math.round(Number(duracao_seg));
      if (!Number.isFinite(duracao) || duracao < 0 || duracao > 180) {
        apagarArquivoMidiaChat(arquivo.filename);
        return res.status(400).json({ erro: 'A mensagem de voz pode ter no máximo 3 minutos.' });
      }
    }
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) {
      if (arquivo) apagarArquivoMidiaChat(arquivo.filename);
      return res.status(404).json({ erro: 'Projeto não encontrado.' });
    }
    if (!(await ehParticipanteOuDono(req.params.id, req.usuarioId))) {
      if (arquivo) apagarArquivoMidiaChat(arquivo.filename);
      return res.status(403).json({ erro: 'Somente o dono e os participantes do projeto podem escrever no chat.' });
    }
    let mensagem;
    try {
      const r = await db.query(
        `INSERT INTO chat_mensagens
           (projeto_id, usuario_id, conteudo, tipo_midia, arquivo_path, mime, tamanho_bytes, duracao_seg)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [
          req.params.id, req.usuarioId,
          conteudo ? String(conteudo).trim() : '',
          arquivo ? infoTipo.tipo : 'texto',
          arquivo ? arquivo.filename : null,
          arquivo ? mimeBase : null,
          arquivo ? arquivo.size : null,
          duracao,
        ]
      );
      mensagem = r.rows[0];
    } catch (err) {
      // Colunas de mídia ainda não existem (migração nova não aplicada):
      // mensagem de texto continua funcionando; mídia avisa com clareza.
      if (err.code !== '42703') throw err;
      if (arquivo) {
        apagarArquivoMidiaChat(arquivo.filename);
        return res.status(503).json({ erro: 'A mídia no chat ainda não está ativada neste servidor (falta rodar a migração do banco). A mensagem de texto continua funcionando.' });
      }
      const r = await db.query(
        `INSERT INTO chat_mensagens (projeto_id, usuario_id, conteudo, tipo_midia)
         VALUES ($1,$2,$3,'texto') RETURNING *`,
        [req.params.id, req.usuarioId, String(conteudo).trim()]
      );
      mensagem = r.rows[0];
    }
    return res.status(201).json({ mensagem: mensagemPublica(mensagem) });
  } catch (err) {
    if (arquivo) apagarArquivoMidiaChat(arquivo.filename);
    console.error('[messages create]', err.message);
    return res.status(500).json({ erro: 'Erro ao enviar a mensagem.' });
  }
});

// GET /api/projects/:id/messages/:messageId/media — entrega o arquivo de
// uma mensagem de mídia SOMENTE para o dono e participantes aprovados.
// A mídia do chat nunca é pública: sem login, 401; sem participar, 403;
// mensagem inexistente, apagada ou sem arquivo, 404.
router.get('/:id/messages/:messageId/media', autenticar, async (req, res) => {
  try {
    const projeto = await buscarProjeto(req.params.id);
    if (!projeto) return res.status(404).json({ erro: 'Projeto não encontrado.' });
    if (!(await ehParticipanteOuDono(req.params.id, req.usuarioId))) {
      return res.status(403).json({ erro: 'Somente o dono e os participantes do projeto podem ver a mídia do chat.' });
    }
    let mensagem;
    try {
      const r = await db.query(
        `SELECT arquivo_path, mime FROM chat_mensagens
         WHERE id = $1 AND projeto_id = $2 AND data_exclusao IS NULL`,
        [req.params.messageId, req.params.id]
      );
      mensagem = r.rows[0];
    } catch (err) {
      if (err.code === '42703') return res.status(404).json({ erro: 'Mídia não encontrada.' });
      throw err;
    }
    if (!mensagem || !mensagem.arquivo_path) {
      return res.status(404).json({ erro: 'Mídia não encontrada.' });
    }
    const caminho = path.join(PASTA_MIDIA_CHAT, path.basename(mensagem.arquivo_path));
    if (!fs.existsSync(caminho)) {
      return res.status(404).json({ erro: 'Mídia não encontrada.' });
    }
    res.setHeader('Content-Type', mensagem.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(caminho);
  } catch (err) {
    console.error('[messages media]', err.message);
    return res.status(500).json({ erro: 'Erro ao buscar a mídia.' });
  }
});

// DELETE /api/projects/:id/messages/:messageId — só o autor (soft delete;
// o arquivo de mídia, se houver, é apagado do disco).
router.delete('/:id/messages/:messageId', autenticar, async (req, res) => {
  try {
    let r;
    try {
      r = await db.query(
        `UPDATE chat_mensagens SET data_exclusao = now()
         WHERE id = $1 AND projeto_id = $2 AND usuario_id = $3 AND data_exclusao IS NULL
         RETURNING id, arquivo_path`,
        [req.params.messageId, req.params.id, req.usuarioId]
      );
    } catch (err) {
      if (err.code !== '42703') throw err; // migração nova ainda não aplicada
      r = await db.query(
        `UPDATE chat_mensagens SET data_exclusao = now()
         WHERE id = $1 AND projeto_id = $2 AND usuario_id = $3 AND data_exclusao IS NULL
         RETURNING id`,
        [req.params.messageId, req.params.id, req.usuarioId]
      );
    }
    if (r.rows.length === 0) {
      return res.status(404).json({ erro: 'Mensagem não encontrada ou você não é o autor.' });
    }
    apagarArquivoMidiaChat(r.rows[0].arquivo_path);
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
