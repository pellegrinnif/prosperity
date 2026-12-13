// Teste da transcrição de áudio e do gancho de IA (sem banco, sem rede
// de verdade): o fetch global é mockado para simular as respostas do
// Gemini — sucesso, 404 de modelo inexistente (descida da lista de
// modelos), falha HTTP e a garantia de que a chave nunca aparece no log.
// A rota é exercitada de verdade (Express + multer em memória).
// Rode com: node test/transcrever.test.js
const assert = require('node:assert');
const express = require('express');

process.env.JWT_SECRET = 'segredo-de-teste';
delete process.env.GEMINI_API_KEY;
delete process.env.GEMINI_MODEL;

const ia = require('../src/utils/ia');
const transcreverRoutes = require('../src/routes/transcrever');

// --- Mock do fetch (chamadas ao Gemini) ---
const fetchOriginal = global.fetch;
let chamadasGemini = [];
let responderGemini = null; // função (url, opcoes) -> resposta simulada

function respostaGeminiOk(texto) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }),
    text: async () => '',
  };
}
function respostaGeminiErro(status, corpo) {
  return {
    ok: false,
    status,
    json: async () => ({}),
    text: async () => corpo || '',
  };
}

global.fetch = async (url, opcoes) => {
  const u = String(url);
  if (u.includes('generativelanguage.googleapis.com')) {
    chamadasGemini.push({ url: u, corpo: JSON.parse(opcoes.body) });
    return responderGemini(u, opcoes);
  }
  return fetchOriginal(url, opcoes);
};

// Captura o log de erro para conferir o diagnóstico (e a ausência da chave).
const logsErro = [];
const consoleErrorOriginal = console.error;
console.error = (...args) => logsErro.push(args.join(' '));

async function principal() {
  // --- Modelos candidatos: padrão + reservas, sem repetir ---
  assert.deepStrictEqual(ia.modelosCandidatos(), [
    'gemini-flash-lite-latest',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
  ]);
  process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite';
  assert.deepStrictEqual(ia.modelosCandidatos(), [
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
  ]);
  delete process.env.GEMINI_MODEL;

  // --- Sem chave: IA indisponível e chamadas devolvem null ---
  assert.strictEqual(ia.iaDisponivel(), false);
  assert.strictEqual(await ia.chamarGemini('oi'), null);
  assert.strictEqual(await ia.transcreverAudio(Buffer.from('audio'), 'audio/webm'), null);
  assert.strictEqual(chamadasGemini.length, 0);

  // --- Sobe só a rota de transcrição, numa porta efêmera ---
  const app = express();
  app.use('/api/transcrever', transcreverRoutes);
  const servidor = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = 'http://127.0.0.1:' + servidor.address().port + '/api/transcrever';

  function formularioAudio(tipoMime) {
    const dados = new FormData();
    dados.append('audio', new Blob([Buffer.from('audio-falso')], { type: tipoMime }), 'voz.webm');
    return dados;
  }
  async function postTranscrever(dados) {
    const res = await fetchOriginal(base, { method: 'POST', body: dados });
    return { status: res.status, corpo: await res.json().catch(() => ({})) };
  }

  try {
    // Sem chave -> 503 com mensagem clara.
    let r = await postTranscrever(formularioAudio('audio/webm'));
    assert.strictEqual(r.status, 503);
    assert.match(r.corpo.erro, /indisponível/);

    // Sem arquivo -> 400.
    r = await postTranscrever(new FormData());
    assert.strictEqual(r.status, 400);

    // Tipo não aceito -> 400.
    r = await postTranscrever(formularioAudio('text/plain'));
    assert.strictEqual(r.status, 400);
    assert.match(r.corpo.erro, /não aceito/);

    // Com chave e Gemini respondendo -> 200 com o texto; o áudio vai
    // como inlineData base64, com o mime do arquivo.
    process.env.GEMINI_API_KEY = 'chave-de-teste-nao-real';
    transcreverRoutes._limparLimites();
    chamadasGemini = [];
    responderGemini = () => respostaGeminiOk('  sei pintar parede e fazer alvenaria  ');
    r = await postTranscrever(formularioAudio('audio/webm;codecs=opus'));
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.corpo.texto, 'sei pintar parede e fazer alvenaria');
    assert.strictEqual(chamadasGemini.length, 1);
    assert.ok(chamadasGemini[0].url.includes('/models/gemini-flash-lite-latest:generateContent'));
    const parteAudio = chamadasGemini[0].corpo.contents[0].parts[1];
    assert.strictEqual(parteAudio.inlineData.mimeType, 'audio/webm');
    assert.strictEqual(Buffer.from(parteAudio.inlineData.data, 'base64').toString(), 'audio-falso');

    // 404 no modelo padrão -> tenta o próximo da lista e consegue.
    transcreverRoutes._limparLimites();
    chamadasGemini = [];
    responderGemini = (url) => (url.includes('gemini-flash-lite-latest')
      ? respostaGeminiErro(404, '{"error":{"message":"model not found"}}')
      : respostaGeminiOk('transcrição do modelo reserva'));
    r = await postTranscrever(formularioAudio('audio/ogg'));
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.corpo.texto, 'transcrição do modelo reserva');
    assert.strictEqual(chamadasGemini.length, 2);
    assert.ok(chamadasGemini[1].url.includes('/models/gemini-3.1-flash-lite:generateContent'));

    // Falha HTTP (não-404) -> 502 claro, sem tentar os outros modelos.
    transcreverRoutes._limparLimites();
    chamadasGemini = [];
    responderGemini = () => respostaGeminiErro(500, 'erro interno simulado');
    r = await postTranscrever(formularioAudio('audio/mp4'));
    assert.strictEqual(r.status, 502);
    assert.match(r.corpo.erro, /Não consegui transcrever/);
    assert.strictEqual(chamadasGemini.length, 1);

    // Limite anônimo: 10/hora; a 11ª chamada -> 429.
    transcreverRoutes._limparLimites();
    responderGemini = () => respostaGeminiOk('texto');
    for (let i = 0; i < 10; i++) {
      r = await postTranscrever(formularioAudio('audio/webm'));
      assert.strictEqual(r.status, 200, 'chamada ' + (i + 1));
    }
    r = await postTranscrever(formularioAudio('audio/webm'));
    assert.strictEqual(r.status, 429);
    assert.match(r.corpo.erro, /Muitas transcrições/);
  } finally {
    servidor.close();
  }

  // Diagnóstico no log: status e modelo registrados, chave NUNCA.
  assert.ok(logsErro.some((l) => l.includes('HTTP 404') && l.includes('gemini-flash-lite-latest')));
  assert.ok(logsErro.some((l) => l.includes('HTTP 500')));
  assert.ok(!logsErro.join('\n').includes('chave-de-teste-nao-real'));

  console.error = consoleErrorOriginal;
  global.fetch = fetchOriginal;
  delete process.env.GEMINI_API_KEY;
  console.log('Teste transcrição OK: 503/400/429/502, sucesso com IA mockada, descida de modelos no 404 e log sem a chave.');
}

principal().catch((err) => {
  console.error = consoleErrorOriginal;
  console.error(err);
  process.exit(1);
});
