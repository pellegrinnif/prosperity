// Voz do "Ouvir" no servidor (16 dez 2026): POST /api/tts { texto }
// devolve o WAV da leitura acolhedora gerada pelo Gemini; GET
// /api/tts/config diz à tela se o recurso está ligado. Cache em memória
// por texto (o mesmo aviso lido de novo não gera outra chamada) e
// limite simples por IP, porque a rota é pública (páginas abertas).
const express = require('express');
const crypto = require('crypto');
const { ttsDisponivel, gerarAudioLeitura } = require('../utils/tts');

const router = express.Router();
const MAX_CARACTERES = 1000;
const cache = new Map(); // hash do texto -> Buffer WAV
const MAX_CACHE = 50;
const pedidosPorIp = new Map(); // ip -> [timestamps]

function dentroDoLimite(ip) {
  const agora = Date.now();
  const recentes = (pedidosPorIp.get(ip) || []).filter((t) => agora - t < 60000);
  recentes.push(agora);
  pedidosPorIp.set(ip, recentes);
  return recentes.length <= 30;
}

router.get('/config', (req, res) => {
  return res.json({ habilitado: ttsDisponivel() });
});

router.post('/', async (req, res) => {
  const texto = String((req.body || {}).texto || '').trim().slice(0, MAX_CARACTERES);
  if (!texto) return res.status(400).json({ erro: 'Texto vazio.' });
  if (!ttsDisponivel()) {
    return res.status(503).json({ erro: 'Voz do servidor não configurada.' });
  }
  if (!dentroDoLimite(req.ip || 'sem-ip')) {
    return res.status(429).json({ erro: 'Muitas leituras seguidas. Aguarde um instante.' });
  }
  const chave = crypto.createHash('sha256').update(texto).digest('hex');
  let audio = cache.get(chave);
  if (!audio) {
    audio = await gerarAudioLeitura(texto);
    if (!audio) {
      return res.status(502).json({ erro: 'Não consegui gerar a leitura agora.' });
    }
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    cache.set(chave, audio);
  }
  res.set('Content-Type', 'audio/wav');
  return res.send(audio);
});

module.exports = router;
