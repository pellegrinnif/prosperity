// Teste headless do voz.js (sem navegador): simula um DOM mínimo e o
// SpeechRecognition, para verificar que o botão de voz é anexado aos campos
// de lista e que o ditado acrescenta um NOVO item por linha.
// Rode com: node test/voz-headless.js
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// --- DOM mínimo simulado ---
function fakeBotao() {
  return {
    type: '', className: '', textContent: '', title: '', dataset: {},
    _handlers: {},
    classList: { add() {}, remove() {} },
    addEventListener(ev, fn) { this._handlers[ev] = fn; },
    click() { if (this._handlers.click) this._handlers.click(); },
  };
}

function fakeCampo(id, tag, valor, lista) {
  return {
    id,
    tagName: tag,
    type: tag === 'TEXTAREA' ? undefined : 'text',
    value: valor,
    dataset: lista ? { lista: '1' } : {},
    disabled: false,
    readOnly: false,
    botoes: [],
    insertAdjacentElement(_pos, el) { this.botoes.push(el); },
    dispatchEvent() {},
    focus() {},
  };
}

const campos = [
  fakeCampo('habilidades', 'TEXTAREA', 'pedreiro', true),
  fakeCampo('competencias', 'TEXTAREA', '', true),
  fakeCampo('recursos', 'TEXTAREA', 'ferramentas\n', true),
  fakeCampo('descricao', 'TEXTAREA', 'Olá', false),
  fakeCampo('habilidades_necessarias', 'TEXTAREA', '', true),
  fakeCampo('titulo', 'INPUT', '', false),
];

const ouvintes = {};
const sandbox = {
  console,
  window: {
    speechSynthesis: { getVoices: () => [], cancel() {}, speak() {} },
  },
  document: {
    body: {},
    querySelectorAll() { return campos; },
    createElement() { return fakeBotao(); },
    addEventListener(ev, fn) { (ouvintes[ev] = ouvintes[ev] || []).push(fn); },
  },
  MutationObserver: class { observe() {} },
  Event: class { constructor() {} },
  alert: () => {},
};
sandbox.window.SpeechRecognition = class {
  constructor() {
    sandbox.window.SpeechRecognition.instancias.push(this);
    this.lang = '';
    this.interimResults = false;
    this.continuous = false;
  }
  start() {}
  stop() { if (this.onend) this.onend(); }
};
sandbox.window.SpeechRecognition.instancias = [];
sandbox.window.webkitSpeechRecognition = undefined;

vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voz.js'), 'utf8'), sandbox);

// Dispara o DOMContentLoaded registrado pelo voz.js.
(ouvintes.DOMContentLoaded || []).forEach((fn) => fn());

// 1. Botão anexado a todos os campos de texto, com o rótulo certo.
for (const campo of campos) {
  assert.strictEqual(campo.botoes.length, 1, `campo ${campo.id} deve ter 1 botão de voz`);
  const esperado = ['habilidades', 'competencias', 'recursos', 'habilidades_necessarias'].includes(campo.id)
    ? '🎙 Falar item'
    : '🎙 Falar';
  assert.strictEqual(campo.botoes[0].textContent, esperado, `rótulo do botão de ${campo.id}`);
}

// Simula um resultado de ditado no campo (via clique no botão).
function ditar(campo, transcricao) {
  campo.botoes[0].click();
  const rec = sandbox.window.SpeechRecognition.instancias.at(-1);
  assert.ok(rec, 'SpeechRecognition deve ter sido criado');
  rec.onresult({
    resultIndex: 0,
    results: [{ isFinal: true, 0: { transcript: transcricao } }],
  });
  rec.onend();
}

// 2. Campo de lista com conteúdo: ditado vira NOVA linha (não cola no item).
ditar(campos[0], 'pintor');
assert.strictEqual(campos[0].value, 'pedreiro\npintor');

// 3. Campo de lista vazio: "pedreiro, pintor" ditado vira duas linhas.
ditar(campos[1], 'pedreiro, pintor');
assert.strictEqual(campos[1].value, 'pedreiro\npintor');

// 4. Campo de lista terminando em quebra de linha: não duplica a quebra.
ditar(campos[2], 'pincéis');
assert.strictEqual(campos[2].value, 'ferramentas\npincéis');

// 5. Campo normal mantém o comportamento antigo (junção com espaço).
ditar(campos[3], 'mundo');
assert.strictEqual(campos[3].value, 'Olá mundo');

// 6. Campo de lista do projeto (habilidades necessárias).
ditar(campos[4], 'jardineiros');
assert.strictEqual(campos[4].value, 'jardineiros');

console.log('Teste voz headless OK: botões nos campos de lista e ditado como novo item por linha.');
