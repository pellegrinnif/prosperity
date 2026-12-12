// Rota de extração de itens de texto livre/ditado (12 dez 2026).
//
// POST /api/extrair  { texto, tipo: 'habilidades' | 'recursos' }
// Devolve { itens, fonte } com os itens propostos para a pessoa confirmar
// ou corrigir na tela (chips) antes de salvar.
//
// Autenticação: com token válido, a IA gratuita pode ser usada (se houver
// GEMINI_API_KEY). Sem token — caso da tela de cadastro, antes de a conta
// existir — responde só pelo caminho determinístico (fallback), para não
// gastar a cota da IA com chamadas anônimas. Nos dois casos a extração
// nunca falha: sem IA, o fallback separa e classifica localmente.
const express = require('express');
const jwt = require('jsonwebtoken');
const { extrairItens } = require('../utils/extracao');

const router = express.Router();

function usuarioAutenticado(req) {
  const cabecalho = req.headers.authorization || '';
  if (!cabecalho.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(cabecalho.slice(7), process.env.JWT_SECRET || 'segredo-padrao-inseguro').id;
  } catch (e) {
    return null;
  }
}

router.post('/', async (req, res) => {
  const { texto, tipo } = req.body || {};
  if (tipo !== 'habilidades' && tipo !== 'recursos') {
    return res.status(400).json({ erro: 'Informe o tipo da extração: "habilidades" ou "recursos".' });
  }
  if (!texto || !String(texto).trim()) {
    return res.status(400).json({ erro: 'Escreva ou dite um texto para organizar.' });
  }
  try {
    const permitirIA = usuarioAutenticado(req) !== null;
    const { itens, fonte } = await extrairItens(String(texto).slice(0, 4000), tipo, { permitirIA });
    return res.json({ itens, fonte });
  } catch (err) {
    console.error('[extrair]', err.message);
    return res.status(500).json({ erro: 'Não consegui organizar o texto. Tente de novo ou digite um item por linha.' });
  }
});

module.exports = router;
