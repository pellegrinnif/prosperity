// Gancho opcional para IA gratuita (Google AI Studio / Gemini), via
// GEMINI_API_KEY. Usado pela classificação CBO (utils/cbo.js), pela
// extração de itens de texto livre (utils/extracao.js) e pela
// transcrição de áudio gravado (routes/transcrever.js).
//
// Modelo: GEMINI_MODEL no .env, com padrão 'gemini-flash-lite-latest'
// (alias que acompanha o Flash-Lite atual, o de maior cota gratuita).
// Se o modelo responder 404 (inexistente para a chave — foi o que
// aconteceu com o antigo gemini-1.5-flash e as chaves novas), tenta em
// seguida 'gemini-3.1-flash-lite' e depois 'gemini-2.5-flash-lite',
// uma tentativa cada, sem loop.
//
// Regras de sempre: sem chave, ou se a chamada falhar (rede, resposta
// inválida, timeout), devolve null — nunca lança exceção e nunca
// bloqueia o fluxo. Quem chama decide o caminho determinístico
// (fallback). Falhas HTTP são registradas no console do servidor
// (status + trecho curto do erro, NUNCA a chave), para o diagnóstico
// não ficar silencioso.

const MODELO_PADRAO = 'gemini-flash-lite-latest';
const MODELOS_RESERVA = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
const TIMEOUT_PADRAO_MS = 8000;
const TIMEOUT_TRANSCRICAO_MS = 30000;

function iaDisponivel() {
  return !!process.env.GEMINI_API_KEY;
}

// Modelos a tentar, em ordem, sem repetir.
function modelosCandidatos() {
  const principal = (process.env.GEMINI_MODEL || '').trim() || MODELO_PADRAO;
  return [...new Set([principal, ...MODELOS_RESERVA])];
}

// Uma chamada ao Gemini com as partes dadas (texto e/ou áudio inline).
// Devolve { texto } em caso de sucesso, { status404: true } se o modelo
// não existir, ou null em qualquer outra falha.
async function chamarModelo(modelo, partes, timeoutMs) {
  const chave = process.env.GEMINI_API_KEY;
  const controle = new AbortController();
  const tempo = setTimeout(() => controle.abort(), timeoutMs);
  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(modelo) +
        ':generateContent?key=' + encodeURIComponent(chave),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: partes }] }),
        signal: controle.signal,
      }
    );
    if (!res.ok) {
      let trecho = '';
      try { trecho = (await res.text()).slice(0, 200).replace(/\s+/g, ' '); } catch (e) { /* sem corpo */ }
      console.error('[ia] Gemini respondeu HTTP ' + res.status + ' (modelo ' + modelo + '): ' + trecho);
      return res.status === 404 ? { status404: true } : null;
    }
    const dados = await res.json();
    const texto = (dados.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('');
    return texto ? { texto } : null;
  } catch (e) {
    console.error('[ia] Falha ao chamar o Gemini (modelo ' + modelo + '): ' + (e && e.message ? e.message : e));
    return null;
  } finally {
    clearTimeout(tempo);
  }
}

// Envia as partes ao Gemini, descendo a lista de modelos quando um
// deles não existe (404). Devolve o texto da resposta ou null.
async function chamarGeminiPartes(partes, timeoutMs) {
  if (!iaDisponivel()) return null;
  for (const modelo of modelosCandidatos()) {
    const resultado = await chamarModelo(modelo, partes, timeoutMs);
    if (resultado && resultado.texto) return resultado.texto;
    if (!resultado || !resultado.status404) return null;
    // 404: modelo inexistente para esta chave — tenta o próximo.
  }
  return null;
}

// Envia um prompt de texto e devolve o texto da resposta, ou null em
// qualquer falha. opcoes.timeoutMs permite um prazo maior que 8s.
async function chamarGemini(prompt, opcoes = {}) {
  const timeoutMs = opcoes.timeoutMs || TIMEOUT_PADRAO_MS;
  return chamarGeminiPartes([{ text: prompt }], timeoutMs);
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

// Transcreve um áudio gravado (Buffer em memória — nada é salvo em
// disco) pedindo a transcrição literal em português, só o texto.
// Devolve o texto transcrito ou null em qualquer falha.
async function transcreverAudio(buffer, mimeType) {
  if (!buffer || !buffer.length) return null;
  const prompt =
    'Transcreva literalmente, em português, o áudio a seguir. ' +
    'Responda SOMENTE com o texto transcrito, sem comentários, sem ' +
    'aspas e sem marcações de tempo. Se não houver fala compreensível, ' +
    'responda com texto vazio.';
  const partes = [
    { text: prompt },
    { inlineData: { mimeType, data: buffer.toString('base64') } },
  ];
  const texto = await chamarGeminiPartes(partes, TIMEOUT_TRANSCRICAO_MS);
  const limpo = texto ? texto.trim() : '';
  return limpo || null;
}

module.exports = {
  iaDisponivel,
  chamarGemini,
  chamarGeminiArrayJSON,
  transcreverAudio,
  modelosCandidatos,
};
