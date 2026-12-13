// Gancho opcional para IA gratuita (Google AI Studio / Gemini), via
// GEMINI_API_KEY. Usado pela classificação CBO (utils/cbo.js), pela
// extração de itens de texto livre (utils/extracao.js) e pela
// transcrição de áudio gravado (routes/transcrever.js).
//
// Modelo: GEMINI_MODEL no .env, com padrão 'gemini-flash-lite-latest'
// (alias que acompanha o Flash-Lite atual, o de maior cota gratuita).
// Se o modelo responder 404 (inexistente para a chave — foi o que
// aconteceu com o antigo gemini-1.5-flash e as chaves novas), tenta em
// seguida 'gemini-3.1-flash-lite' e depois 'gemini-2.5-flash-lite'.
//
// Prazo: 20s para extração/classificação (o prompt cresceu e a
// primeira chamada do modelo pode demorar — com 8s, o Organizar caía
// para o fallback por timeout no Dell, 13 dez 2026). Configurável via
// GEMINI_TIMEOUT_MS no .env. A transcrição de áudio tem prazo próprio
// maior (30s), nunca menor que o configurado.
//
// Tentativas: no máximo 2 por operação, sem loop. Se a primeira
// falhar por 404 (modelo inexistente), timeout ou erro transitório de
// rede, tenta UMA vez o próximo modelo da lista (reserva). Erro HTTP
// que não é 404 (ex.: 500, cota) não repete: desistir logo e deixar o
// caminho determinístico responder é melhor que segurar a tela.
//
// Regras de sempre: sem chave, ou se as tentativas falharem (rede,
// resposta inválida, timeout), devolve null — nunca lança exceção e
// nunca bloqueia o fluxo. Quem chama decide o caminho determinístico
// (fallback). Falhas são registradas no console do servidor (motivo +
// modelo, NUNCA a chave), para o diagnóstico não ficar silencioso.

const MODELO_PADRAO = 'gemini-flash-lite-latest';
const MODELOS_RESERVA = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
const TIMEOUT_PADRAO_MS = 20000;
const TIMEOUT_TRANSCRICAO_MS = 30000;
const MAX_TENTATIVAS = 2;

function iaDisponivel() {
  return !!process.env.GEMINI_API_KEY;
}

// Prazo das chamadas de texto (extração/classificação): GEMINI_TIMEOUT_MS
// no .env, se for um número são (1s a 120s); senão, o padrão de 20s.
function timeoutPadraoMs() {
  const configurado = parseInt(process.env.GEMINI_TIMEOUT_MS, 10);
  if (Number.isFinite(configurado) && configurado >= 1000 && configurado <= 120000) {
    return configurado;
  }
  return TIMEOUT_PADRAO_MS;
}

// Modelos a tentar, em ordem, sem repetir.
function modelosCandidatos() {
  const principal = (process.env.GEMINI_MODEL || '').trim() || MODELO_PADRAO;
  return [...new Set([principal, ...MODELOS_RESERVA])];
}

// Uma chamada ao Gemini com as partes dadas (texto e/ou áudio inline).
// Devolve { texto } em caso de sucesso; { status404: true } se o modelo
// não existir; { timeout: true } se o prazo esgotar; { rede: true,
// mensagem } em erro transitório de rede; ou null em qualquer outra
// falha (erro HTTP que não é 404, resposta vazia).
async function chamarModelo(modelo, partes, timeoutMs) {
  const chave = process.env.GEMINI_API_KEY;
  const controle = new AbortController();
  let expirou = false;
  const tempo = setTimeout(() => {
    expirou = true;
    controle.abort();
  }, timeoutMs);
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
    if (expirou) return { timeout: true };
    return { rede: true, mensagem: e && e.message ? e.message : String(e) };
  } finally {
    clearTimeout(tempo);
  }
}

// Envia as partes ao Gemini, com no máximo MAX_TENTATIVAS tentativas:
// a primeira no modelo principal e, se ela falhar por 404, timeout ou
// erro de rede, uma segunda no próximo modelo da lista. Devolve o
// texto da resposta ou null (quem chama usa o fallback).
async function chamarGeminiPartes(partes, timeoutMs) {
  if (!iaDisponivel()) return null;
  const candidatos = modelosCandidatos().slice(0, MAX_TENTATIVAS);
  for (let i = 0; i < candidatos.length; i++) {
    const modelo = candidatos[i];
    const resultado = await chamarModelo(modelo, partes, timeoutMs);
    if (resultado && resultado.texto) return resultado.texto;
    const proximo = candidatos[i + 1];
    const repetivel = resultado && (resultado.status404 || resultado.timeout || resultado.rede);
    if (!repetivel) return null;
    // Log claro do motivo e do próximo passo, sem nunca registrar a chave.
    let motivo;
    if (resultado.timeout) {
      motivo = 'Tempo esgotado após ' + Math.round(timeoutMs / 1000) + 's no modelo ' + modelo;
    } else if (resultado.rede) {
      motivo = 'Erro de rede ao chamar o modelo ' + modelo + ' (' + resultado.mensagem + ')';
    } else {
      motivo = 'Modelo ' + modelo + ' não existe para esta chave (HTTP 404)';
    }
    if (proximo) {
      console.error('[ia] ' + motivo + '; tentando o modelo de reserva ' + proximo + '.');
    } else {
      console.error('[ia] ' + motivo + '; desistindo para o caminho determinístico (fallback).');
      return null;
    }
  }
  return null;
}

// Envia um prompt de texto e devolve o texto da resposta, ou null em
// qualquer falha. opcoes.timeoutMs permite um prazo diferente do
// padrão (20s, ou GEMINI_TIMEOUT_MS no .env).
async function chamarGemini(prompt, opcoes = {}) {
  const timeoutMs = opcoes.timeoutMs || timeoutPadraoMs();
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
// Devolve o texto transcrito ou null em qualquer falha. Prazo próprio
// de 30s, ou o configurado em GEMINI_TIMEOUT_MS se ele for maior.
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
  const timeoutMs = Math.max(TIMEOUT_TRANSCRICAO_MS, timeoutPadraoMs());
  const texto = await chamarGeminiPartes(partes, timeoutMs);
  const limpo = texto ? texto.trim() : '';
  return limpo || null;
}

module.exports = {
  iaDisponivel,
  chamarGemini,
  chamarGeminiArrayJSON,
  transcreverAudio,
  modelosCandidatos,
  timeoutPadraoMs,
};
