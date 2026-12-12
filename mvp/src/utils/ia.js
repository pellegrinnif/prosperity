// Gancho opcional para IA gratuita (Google AI Studio / Gemini), via
// GEMINI_API_KEY. Usado pela classificação CBO (utils/cbo.js) e pela
// extração de itens de texto livre (utils/extracao.js).
//
// Regras de sempre: sem chave, ou se a chamada falhar (rede, resposta
// inválida, timeout de 8s), devolve null — nunca lança exceção e nunca
// bloqueia o fluxo. Quem chama decide o caminho determinístico (fallback).

function iaDisponivel() {
  return !!process.env.GEMINI_API_KEY;
}

// Envia um prompt e devolve o texto da resposta, ou null em qualquer falha.
async function chamarGemini(prompt) {
  const chave = process.env.GEMINI_API_KEY;
  if (!chave) return null;
  try {
    const controle = new AbortController();
    const tempo = setTimeout(() => controle.abort(), 8000);
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + encodeURIComponent(chave),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: controle.signal,
      }
    );
    clearTimeout(tempo);
    if (!res.ok) return null;
    const dados = await res.json();
    const texto = (dados.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('');
    return texto || null;
  } catch (e) {
    return null;
  }
}

// Envia um prompt pedindo um array JSON e devolve o array já parseado,
// ou null em qualquer falha (inclusive JSON inválido).
async function chamarGeminiArrayJSON(prompt) {
  const texto = await chamarGemini(prompt);
  if (!texto) return null;
  const inicio = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  if (inicio < 0 || fim <= inicio) return null;
  try {
    const parsed = JSON.parse(texto.slice(inicio, fim + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch (e) {
    return null;
  }
}

module.exports = { iaDisponivel, chamarGemini, chamarGeminiArrayJSON };
