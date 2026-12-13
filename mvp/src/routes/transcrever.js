// Rota de transcrição de áudio gravado (12 dez 2026).
//
// POST /api/transcrever  (multipart, campo de arquivo "audio")
// Devolve { texto } com a transcrição literal em português.
//
// Por que existe: o ditado do navegador (Web Speech API) só funciona no
// Chrome/Edge — no Brave, por exemplo, ele falha com erro "network".
// Aqui a pessoa grava a voz (MediaRecorder, qualquer navegador) e o
// servidor transcreve com a IA gratuita (Gemini). O áudio é processado
// em memória e descartado: NUNCA é salvo em disco pela plataforma.
// No plano gratuito, o Google pode usar o conteúdo enviado para
// melhorar os modelos dele — ver a nota de privacidade no README.
//
// Autenticação opcional, como em /api/extrair (a tela de cadastro usa
// antes de a conta existir), com limite simples por IP em memória para
// proteger a cota gratuita: 10 transcrições/hora anônimo, 60/hora
// autenticado. Sem GEMINI_API_KEY, responde 503 com mensagem clara e a
// tela mantém o ditado do Chrome e a digitação.
const express = require('express');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { iaDisponivel, transcreverAudio } = require('../utils/ia');

const router = express.Router();

// Formatos aceitos (webm/ogg do MediaRecorder, mp4/m4a do Safari,
// wav/mp3 de arquivos) e o mime enviado ao Gemini para cada um.
const MIMES_AUDIO = {
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
};

const uploadAudio = multer({
  storage: multer.memoryStorage(), // em memória: o áudio nunca vai ao disco
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const mimeBase = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (MIMES_AUDIO[mimeBase]) return cb(null, true);
    const erro = new Error('Formato de áudio não aceito para transcrição. Grave a voz aqui na tela (webm, ogg, mp4, m4a, wav ou mp3, até 10 MB).');
    erro.status = 400;
    return cb(erro);
  },
}).single('audio');

function receberAudio(req, res, next) {
  uploadAudio(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ erro: 'O áudio é muito grande para transcrever. O limite é 10 MB — grave um trecho mais curto.' });
    }
    return res.status(err.status || 400).json({
      erro: err.message || 'Não consegui receber o áudio. Tente gravar de novo ou digite o texto.',
    });
  });
}

function usuarioAutenticado(req) {
  const cabecalho = req.headers.authorization || '';
  if (!cabecalho.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(cabecalho.slice(7), process.env.JWT_SECRET || 'segredo-padrao-inseguro').id;
  } catch (e) {
    return null;
  }
}

// Limite simples em memória (janela de 1 hora por IP/usuário). Some ao
// reiniciar o servidor — proporcional ao piloto; a cota do plano
// gratuito continua sendo a proteção de fundo.
const JANELA_MS = 60 * 60 * 1000;
const LIMITE_ANONIMO = 10;
const LIMITE_AUTENTICADO = 60;
const historico = new Map(); // chave -> [instantes das chamadas]

function dentroDoLimite(chave, limite) {
  const agora = Date.now();
  const recentes = (historico.get(chave) || []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= limite) {
    historico.set(chave, recentes);
    return false;
  }
  recentes.push(agora);
  historico.set(chave, recentes);
  return true;
}

router.post('/', receberAudio, async (req, res) => {
  if (!req.file || !req.file.buffer || !req.file.buffer.length) {
    return res.status(400).json({ erro: 'Nenhum áudio recebido. Grave a sua voz e tente de novo, ou digite o texto.' });
  }
  if (!iaDisponivel()) {
    return res.status(503).json({
      erro: 'A transcrição de voz está indisponível no momento. Tente o ditado do Chrome ou digite o texto.',
    });
  }
  const usuarioId = usuarioAutenticado(req);
  const chave = usuarioId !== null ? 'usuario:' + usuarioId : 'ip:' + (req.ip || 'desconhecido');
  const limite = usuarioId !== null ? LIMITE_AUTENTICADO : LIMITE_ANONIMO;
  if (!dentroDoLimite(chave, limite)) {
    return res.status(429).json({
      erro: 'Muitas transcrições seguidas. Espere um pouco e tente de novo, ou digite o texto.',
    });
  }
  try {
    const mimeBase = String(req.file.mimetype || '').split(';')[0].trim().toLowerCase();
    const texto = await transcreverAudio(req.file.buffer, MIMES_AUDIO[mimeBase]);
    if (!texto) {
      return res.status(502).json({
        erro: 'Não consegui transcrever o áudio agora. Tente gravar de novo, mais perto do microfone, ou digite o texto.',
      });
    }
    return res.json({ texto });
  } catch (err) {
    console.error('[transcrever]', err.message);
    return res.status(502).json({
      erro: 'Não consegui transcrever o áudio agora. Tente gravar de novo ou digite o texto.',
    });
  }
});

// Só para os testes (limpa o histórico do limite por IP).
router._limparLimites = () => historico.clear();

module.exports = router;
