// Rotas de endereço (13 dez 2026): autocomplete e endereço reverso via
// OpenStreetMap/Nominatim, com o servidor fazendo a ponte (identificação
// adequada, cache e throttle de 1 req/s em utils/endereco.js).
//
// Públicas de propósito: o cadastro usa o autocomplete antes do login.
// Contra abuso, limite simples por IP; e a consulta nunca devolve dado
// de usuário — só lugares do mapa aberto.
const express = require('express');
const {
  buscarEnderecos, reverterEndereco, latitudeValida, longitudeValida,
} = require('../utils/endereco');

const router = express.Router();

// Limite por IP: 30 consultas/minuto (buscar + reverso somados). O
// autocomplete com debounce usa bem menos que isso no uso normal.
const LIMITE_POR_MINUTO = 30;
const consultasPorIp = new Map(); // ip -> [timestamps]

function dentroDoLimite(ip) {
  const agora = Date.now();
  const recentes = (consultasPorIp.get(ip) || [])
    .filter((t) => agora - t < 60 * 1000);
  if (recentes.length >= LIMITE_POR_MINUTO) {
    consultasPorIp.set(ip, recentes);
    return false;
  }
  recentes.push(agora);
  consultasPorIp.set(ip, recentes);
  if (consultasPorIp.size > 1000) {
    for (const [chave, tempos] of consultasPorIp) {
      if (!tempos.some((t) => agora - t < 60 * 1000)) consultasPorIp.delete(chave);
    }
  }
  return true;
}

const ERRO_SERVICO = 'Não consegui consultar o mapa agora. Você pode digitar o endereço e marcar o ponto no mapa manualmente.';

// GET /api/endereco/buscar?q=... — lista de locais correspondentes.
router.get('/buscar', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3) return res.json({ resultados: [] });
  if (q.length > 200) {
    return res.status(400).json({ erro: 'Consulta de endereço muito longa.' });
  }
  if (!dentroDoLimite(req.ip || 'sem-ip')) {
    return res.status(429).json({ erro: 'Muitas consultas de endereço em pouco tempo. Aguarde um minuto e tente de novo.' });
  }
  try {
    const resultados = await buscarEnderecos(q);
    return res.json({ resultados });
  } catch (err) {
    console.error('[endereco buscar]', err.message);
    return res.status(502).json({ erro: ERRO_SERVICO });
  }
});

// GET /api/endereco/reverso?lat=...&lng=... — endereço do ponto do mapa.
router.get('/reverso', async (req, res) => {
  const lat = latitudeValida(req.query.lat);
  const lng = longitudeValida(req.query.lng);
  if (lat === null || lng === null) {
    return res.status(400).json({ erro: 'Informe latitude e longitude válidas.' });
  }
  if (!dentroDoLimite(req.ip || 'sem-ip')) {
    return res.status(429).json({ erro: 'Muitas consultas de endereço em pouco tempo. Aguarde um minuto e tente de novo.' });
  }
  try {
    const resultado = await reverterEndereco(lat, lng);
    return res.json({ resultado });
  } catch (err) {
    console.error('[endereco reverso]', err.message);
    return res.status(502).json({ erro: ERRO_SERVICO });
  }
});

module.exports = router;
