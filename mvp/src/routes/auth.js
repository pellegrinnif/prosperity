// Rotas de autenticação: cadastro (com consentimentos LGPD) e login.
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { registrarAuditoria } = require('../audit');
const { normalizar, normalizarLista, parseLista, textoOriginal } = require('../utils/normalize');
const { sincronizarClassificacoes } = require('../utils/cbo');
const { sincronizarCategorias } = require('../utils/recursos');
const {
  sanitizarEndereco, salvarEndereco, localizacaoCurta,
  latitudeValida, longitudeValida,
} = require('../utils/endereco');
const {
  clientIdGoogle, googleHabilitado, verificarCredencialGoogle,
} = require('../utils/google');
const { enviarEmail } = require('../mailer');
const {
  gerarTokenRedefinicao, hashToken, expiracao,
} = require('../utils/redefinicao-senha');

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
// Habilidades e competências viraram um campo único ("o que você sabe e
// gosta de fazer", 12 dez 2026): a resposta junta as duas colunas em
// `habilidades` (sem duplicar) e devolve `competencias` vazia, para não
// quebrar clientes antigos.
function usuarioPublico(row) {
  const { senha_hash, google_sub, ...resto } = row;
  resto.temSenha = Boolean(senha_hash);
  resto.habilidades = juntarListas(resto.habilidades, resto.competencias);
  resto.competencias = [];
  return resto;
}

// Junta duas listas de itens sem duplicar (comparação normalizada),
// mantendo a primeira escrita de cada item.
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

// POST /api/auth/register
router.post('/register', async (req, res) => {
  const {
    nome, email, senha, telefone, localizacao_texto, latitude, longitude,
    habilidades, competencias, recursos, consentimentos,
    habilidades_texto, recursos_texto,
    endereco_texto, bairro, cidade, uf,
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

    // Campo único: habilidades + competencias (se um cliente antigo ainda
    // mandar os dois) viram uma lista só, gravada em `habilidades`.
    const hab = juntarListas(parseLista(habilidades), parseLista(competencias));
    const comp = [];
    const rec = parseLista(recursos);
    const senhaHash = await bcrypt.hash(String(senha), 10);

    // Endereço com mapa (13 dez 2026): estruturado quando a tela manda;
    // localizacao_texto continua sendo o resumo público ("Bairro,
    // Cidade/UF") e é derivado do estruturado se não vier.
    const endereco = sanitizarEndereco({ endereco_texto, bairro, cidade, uf });
    const valores = [
      nome, email, telefone || null, senhaHash,
      localizacao_texto || localizacaoCurta(endereco || {}) || null,
      latitudeValida(latitude),
      longitudeValida(longitude),
      hab, comp, rec,
      normalizarLista(hab), normalizarLista(comp), normalizarLista(rec),
    ];
    let result;
    try {
      // Bloco único (13 dez 2026): guarda também o texto original
      // descrito, junto com os itens organizados.
      result = await db.query(
        `INSERT INTO usuarios
           (nome, email, telefone, senha_hash, localizacao_texto, latitude, longitude,
            habilidades, competencias, recursos,
            habilidades_norm, competencias_norm, recursos_norm,
            habilidades_texto, recursos_texto)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [...valores, textoOriginal(habilidades_texto) ?? null, textoOriginal(recursos_texto) ?? null]
      );
    } catch (err) {
      // Colunas do texto original ainda não existem (migração
      // db/migration-texto-original.sql não aplicada): cadastra só com
      // os itens, sem quebrar o fluxo.
      if (err.code !== '42703') throw err;
      result = await db.query(
        `INSERT INTO usuarios
           (nome, email, telefone, senha_hash, localizacao_texto, latitude, longitude,
            habilidades, competencias, recursos,
            habilidades_norm, competencias_norm, recursos_norm)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        valores
      );
    }
    const usuario = result.rows[0];
    // Endereço estruturado em colunas próprias (migração
    // db/migration-endereco.sql); sem ela, segue só com o resumo e as
    // coordenadas, sem quebrar o cadastro.
    if (endereco && await salvarEndereco(db, 'usuarios', usuario.id, endereco)) {
      Object.assign(usuario, endereco);
    }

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

    // Classifica as habilidades pela CBO e os recursos por categoria
    // (mapa/dicionário + gancho de IA em segundo plano). Nunca quebra o cadastro.
    await sincronizarClassificacoes(db, usuario.id, hab);
    await sincronizarCategorias(db, { usuarioId: usuario.id }, rec);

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
    // Conta criada só com Google não tem senha própria: a tela deve
    // orientar para o botão do Google em vez de dizer "senha inválida".
    if (!usuario.senha_hash) {
      return res.status(401).json({
        erro: 'Esta conta foi criada com o Google. Toque em "Entrar com o Google" para acessar.',
        usarGoogle: true,
      });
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


// POST /api/auth/esqueci-senha — envia link de redefinição por e-mail.
// Resposta sempre genérica (não revela se o e-mail tem conta). Conta só
// Google não tem senha: nenhum link é enviado, a orientação vai na tela
// de login pelo botão do Google. Sem a migração, responde genérico igual.
router.post('/esqueci-senha', async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const generica = {
    mensagem: 'Se este e-mail tiver uma conta com senha, você receberá um link para criar uma nova senha. O link vale por 1 hora.',
  };
  if (!email) return res.status(400).json({ erro: 'Informe o seu e-mail.' });
  try {
    const r = await db.query(
      'SELECT id, nome, email, senha_hash, ativo FROM usuarios WHERE lower(email) = $1',
      [email]
    );
    const usuario = r.rows[0];
    if (usuario && usuario.ativo && usuario.senha_hash) {
      const token = gerarTokenRedefinicao();
      await db.query(
        `INSERT INTO redefinicoes_senha (usuario_id, token_hash, expira_em)
         VALUES ($1, $2, $3)`,
        [usuario.id, hashToken(token), expiracao()]
      );
      const base = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
      const link = `${base}/redefinir-senha.html?token=${token}`;
      await enviarEmail({
        para: usuario.email,
        assunto: 'Redefinir sua senha — Plataforma Prosperidade',
        texto: `Olá, ${usuario.nome}!\n\n` +
          'Recebemos um pedido para redefinir a sua senha na Plataforma Prosperidade.\n\n' +
          `Para criar uma nova senha, abra este link (vale por 1 hora e só pode ser usado uma vez):\n${link}\n\n` +
          'Se não foi você que pediu, ignore este e-mail — sua senha continua a mesma.\n\n' +
          'Projeto Prosperidade — problemas e soluções moram perto.',
      });
      await registrarAuditoria({
        tabela: 'usuarios', registroId: usuario.id, acao: 'redefinicao_senha_solicitada',
        usuarioId: usuario.id, ip: req.ip || null, detalhes: 'Link de redefinição enviado por e-mail.',
      });
    }
    return res.json(generica);
  } catch (err) {
    // Migração pendente ou falha de envio: a resposta continua genérica.
    console.error('[auth/esqueci-senha]', err.message);
    return res.json(generica);
  }
});

// POST /api/auth/redefinir-senha — troca a senha com o token do link.
router.post('/redefinir-senha', async (req, res) => {
  const { token, nova_senha } = req.body || {};
  if (!token || !nova_senha) {
    return res.status(400).json({ erro: 'Link e nova senha são obrigatórios.' });
  }
  if (String(nova_senha).length < 6) {
    return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
  }
  try {
    const r = await db.query(
      `SELECT id, usuario_id FROM redefinicoes_senha
       WHERE token_hash = $1 AND usado_em IS NULL AND expira_em > now()`,
      [hashToken(token)]
    );
    if (r.rows.length === 0) {
      return res.status(400).json({
        erro: 'Este link não vale mais (expirou ou já foi usado). Peça um novo em "Esqueci minha senha".',
      });
    }
    const pedido = r.rows[0];
    const senhaHash = await bcrypt.hash(String(nova_senha), 10);
    await db.query('UPDATE usuarios SET senha_hash = $1 WHERE id = $2', [senhaHash, pedido.usuario_id]);
    await db.query('UPDATE redefinicoes_senha SET usado_em = now() WHERE id = $1', [pedido.id]);
    // Invalida outros links pendentes da mesma conta.
    await db.query(
      'UPDATE redefinicoes_senha SET usado_em = now() WHERE usuario_id = $1 AND usado_em IS NULL',
      [pedido.usuario_id]
    );
    await registrarAuditoria({
      tabela: 'usuarios', registroId: pedido.usuario_id, acao: 'senha_redefinida',
      usuarioId: pedido.usuario_id, ip: req.ip || null, detalhes: 'Senha redefinida pelo link do e-mail.',
    });
    return res.json({ mensagem: 'Senha alterada. Agora é só entrar com a nova senha.' });
  } catch (err) {
    console.error('[auth/redefinir-senha]', err.message);
    return res.status(500).json({ erro: 'Erro ao redefinir a senha. Tente novamente.' });
  }
});

// GET /api/auth/google/config — diz à tela se o login Google está
// habilitado e qual é o client_id público (não é segredo: vai no botão).
router.get('/google/config', (req, res) => {
  return res.json({ habilitado: googleHabilitado(), clientId: clientIdGoogle() || null });
});

// POST /api/auth/google — recebe a credencial do Google Identity
// Services, confirma no Google e entra (ou cria/vincula a conta).
// - Conta existente (por google_sub ou por e-mail verificado): entra e,
//   se ainda não tinha google_sub, vincula.
// - Conta nova: exige consentimentos.termo_uso === true (mesma regra do
//   cadastro por e-mail) e grava os demais consentimentos enviados.
router.post('/google', async (req, res) => {
  const { credencial, consentimentos } = req.body || {};
  const ip = req.ip || null;
  try {
    const google = await verificarCredencialGoogle(credencial);

    let usuario = null;
    try {
      const porSub = await db.query('SELECT * FROM usuarios WHERE google_sub = $1', [google.sub]);
      usuario = porSub.rows[0] || null;
    } catch (err) {
      // Coluna google_sub ainda não existe (migração não aplicada).
      if (err.code !== '42703') throw err;
      return res.status(503).json({
        erro: 'O login com Google ainda precisa da migração do banco (db/migration-google-login.sql). Rode-a no Dell e tente de novo.',
      });
    }

    if (!usuario) {
      const porEmail = await db.query('SELECT * FROM usuarios WHERE email = $1', [google.email]);
      usuario = porEmail.rows[0] || null;
      if (usuario) {
        // E-mail verificado pelo Google + aud conferido: vincula a conta.
        await db.query('UPDATE usuarios SET google_sub = $1 WHERE id = $2', [google.sub, usuario.id]);
        usuario.google_sub = google.sub;
      }
    }

    if (!usuario) {
      if (!consentimentos || consentimentos.termo_uso !== true) {
        return res.status(400).json({
          erro: 'Para criar a conta com o Google, é necessário aceitar o Termo de Uso primeiro (marque a caixa na tela de cadastro).',
          exigeTermo: true,
        });
      }
      const criado = await db.query(
        `INSERT INTO usuarios (nome, email, senha_hash, google_sub)
         VALUES ($1, $2, NULL, $3)
         RETURNING *`,
        [google.nome, google.email, google.sub]
      );
      usuario = criado.rows[0];
      for (const tipo of TIPOS_CONSENTIMENTO) {
        await db.query(
          `INSERT INTO consentimentos_lgpd (usuario_id, tipo_consentimento, aceito, ip_registro, versao_politica)
           VALUES ($1,$2,$3,$4,'1.0')
           ON CONFLICT (usuario_id, tipo_consentimento) DO NOTHING`,
          [usuario.id, tipo, consentimentos[tipo] === true, ip]
        );
      }
      await registrarAuditoria({
        tabela: 'usuarios', registroId: usuario.id, acao: 'cadastro_google',
        usuarioId: usuario.id, ip, detalhes: 'Conta criada com login Google.',
      });
      return res.status(201).json({ token: gerarToken(usuario.id), usuario: usuarioPublico(usuario), novaConta: true });
    }

    if (!usuario.ativo) {
      return res.status(401).json({ erro: 'E-mail ou senha inválidos.' });
    }
    await registrarAuditoria({
      tabela: 'usuarios', registroId: usuario.id, acao: 'login_google',
      usuarioId: usuario.id, ip, detalhes: 'Login realizado com Google.',
    });
    return res.json({ token: gerarToken(usuario.id), usuario: usuarioPublico(usuario) });
  } catch (err) {
    if (err.codigo === 'google_desabilitado') {
      return res.status(503).json({ erro: 'Login com Google não configurado no servidor ainda (defina GOOGLE_CLIENT_ID no .env).' });
    }
    if (err.codigo === 'credencial_invalida') {
      return res.status(401).json({ erro: err.message });
    }
    console.error('[auth/google]', err.message);
    return res.status(500).json({ erro: 'Erro ao entrar com o Google. Tente novamente.' });
  }
});

module.exports = router;
