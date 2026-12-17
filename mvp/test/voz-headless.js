// Teste headless do voz.js (sem navegador): simula um DOM mínimo e o
// SpeechRecognition, para verificar que o botão de voz é anexado aos campos
// de lista, que o ditado acrescenta um NOVO item por linha neles, que a
// caixa do bloco único de habilidades/recursos (13 dez 2026) recebe o
// ditado como texto livre, sem botão automático duplicado, e que a
// detecção antecipada (Brave / falha já observada neste navegador) faz o
// botão nascer "🎙 Gravar" e o "Ouvir" nascer desabilitado, sem mensagem
// de não-suporte no caminho (13 dez 2026).
// Rode com: node test/voz-headless.js
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// --- DOM mínimo simulado ---
function fakeBotao() {
  return {
    type: '', className: '', textContent: '', title: '', dataset: {}, disabled: false,
    _handlers: {},
    classList: { _classes: new Set(), add(c) { this._classes.add(c); }, remove(c) { this._classes.delete(c); }, contains(c) { return this._classes.has(c); } },
    addEventListener(ev, fn) { this._handlers[ev] = fn; },
    click() { if (this._handlers.click) this._handlers.click(); },
  };
}

function fakeCampo(id, tag, valor, lista, blocoItens, semVoz) {
  return {
    id,
    tagName: tag,
    type: tag === 'TEXTAREA' ? undefined : 'text',
    value: valor,
    dataset: semVoz ? { semVoz: '1' } : (blocoItens ? { blocoItens: '1' } : (lista ? { lista: '1' } : {})),
    disabled: false,
    readOnly: false,
    botoes: [],
    eventos: [],
    insertAdjacentElement(_pos, el) { this.botoes.push(el); },
    dispatchEvent(ev) { this.eventos.push(ev && ev.type); },
    focus() {},
  };
}

const campos = [
  fakeCampo('habilidades', 'TEXTAREA', 'eu sei pintar', false, true),
  fakeCampo('competencias', 'TEXTAREA', '', true),
  fakeCampo('recursos', 'TEXTAREA', 'ferramentas\n', true),
  fakeCampo('descricao', 'TEXTAREA', 'Olá', false),
  fakeCampo('habilidades_necessarias', 'TEXTAREA', '', false, true),
  fakeCampo('titulo', 'INPUT', '', false),
  // Caixa de mensagem do chat: sem ditado (só mensagem de voz).
  fakeCampo('nova-mensagem', 'TEXTAREA', '', false, false, true),
];

const ouvintes = {};
const botoesOuvirNaTela = [];
const temporizadores = [];
const sandbox = {
  console,
  escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  setTimeout: (fn) => { temporizadores.push(fn); return temporizadores.length; },
  window: {
    speechSynthesis: { getVoices: () => [], cancel() {}, speak() {} },
  },
  document: {
    body: {},
    querySelectorAll(seletor) { return seletor.startsWith('[data-falar]') ? botoesOuvirNaTela : campos; },
    createElement() { return fakeBotao(); },
    addEventListener(ev, fn) { (ouvintes[ev] = ouvintes[ev] || []).push(fn); },
  },
  MutationObserver: class { observe() {} },
  Event: class { constructor(type) { this.type = type; } },
  CustomEvent: class { constructor(type) { this.type = type; } },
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

// 1. Botão anexado aos campos de texto, com o rótulo certo. A caixa do
// bloco único NÃO recebe botão automático (o extracao.js cria o dela,
// à direita da caixa).
for (const campo of campos) {
  if (campo.dataset.blocoItens === '1') {
    assert.strictEqual(campo.botoes.length, 0, `campo ${campo.id} do bloco único não deve ganhar botão automático`);
    continue;
  }
  if (campo.dataset.semVoz === '1') {
    assert.strictEqual(campo.botoes.length, 0, `campo ${campo.id} (chat) não deve ganhar botão de ditado`);
    continue;
  }
  assert.strictEqual(campo.botoes.length, 1, `campo ${campo.id} deve ter 1 botão de voz`);
  const esperado = ['competencias', 'recursos'].includes(campo.id)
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

// 2. Caixa do bloco único: ditado entra como texto livre, juntado com
// espaço e sem quebrar nas vírgulas (quem separa é a organização
// automática do extracao.js, disparada pelo evento pp-texto-falado).
sandbox.inserirTextoFalado(campos[0], 'e fazer alvenaria, também cozinho');
assert.strictEqual(campos[0].value, 'eu sei pintar e fazer alvenaria, também cozinho');
assert.ok(campos[0].eventos.includes('pp-texto-falado'),
  'texto falado deve disparar pp-texto-falado (gatilho da organização automática)');
assert.strictEqual(sandbox.rotuloBotaoFalar(campos[0]), '🎙 Falar');
assert.strictEqual(sandbox.rotuloBotaoGravar(campos[0]), '🎙 Gravar');

// 3. Campo de lista vazio: "pedreiro, pintor" ditado vira duas linhas.
ditar(campos[1], 'pedreiro, pintor');
assert.strictEqual(campos[1].value, 'pedreiro\npintor');

// 4. Campo de lista terminando em quebra de linha: não duplica a quebra.
ditar(campos[2], 'pincéis');
assert.strictEqual(campos[2].value, 'ferramentas\npincéis');

// 5. Campo normal mantém o comportamento antigo (junção com espaço).
ditar(campos[3], 'mundo');
assert.strictEqual(campos[3].value, 'Olá mundo');

// 6. Caixa do bloco único do projeto (habilidades necessárias), vazia.
sandbox.inserirTextoFalado(campos[4], 'precisamos de pedreiros, pintores e alguém que saiba jardinagem');
assert.strictEqual(campos[4].value, 'precisamos de pedreiros, pintores e alguém que saiba jardinagem');

// 7. Sem voz em português (caso Brave): getVoices vazio e o prazo de
// verificação vence — o botão "Ouvir" fica desabilitado e explicando.
const botaoOuvirExistente = fakeBotao();
botaoOuvirExistente.dataset = { falar: 'Texto do projeto', rotuloOuvir: 'Ouvir' };
botaoOuvirExistente.textContent = '🔊 Ouvir';
botoesOuvirNaTela.push(botaoOuvirExistente);
temporizadores.forEach((fn) => fn()); // vence o prazo de 1,5s da verificação
assert.strictEqual(botaoOuvirExistente.disabled, true, 'Ouvir deve desabilitar sem voz pt-BR');
assert.ok(botaoOuvirExistente.textContent.includes('indisponível neste navegador'),
  'rótulo deve explicar a indisponibilidade');
assert.ok(botaoOuvirExistente.title.includes('Google Chrome'), 'title deve indicar onde funciona');
const htmlIndisponivel = sandbox.botaoOuvir('Texto do projeto');
assert.ok(htmlIndisponivel.includes('disabled'), 'botão novo já nasce desabilitado sem voz pt-BR');
assert.ok(htmlIndisponivel.includes('indisponível neste navegador'));

// 8. Com voz pt-BR (caso Chrome): o botão "Ouvir" nasce normal e clicável.
const sandboxChrome = {
  console,
  escapeHtml: sandbox.escapeHtml,
  setTimeout: () => 0,
  window: {
    speechSynthesis: {
      getVoices: () => [{ lang: 'en-US' }, { lang: 'pt-BR' }],
      cancel() {}, speak() {},
    },
  },
  document: {
    body: {},
    querySelectorAll() { return []; },
    createElement() { return fakeBotao(); },
    addEventListener() {},
  },
  MutationObserver: class { observe() {} },
  Event: class { constructor() {} },
  alert: () => {},
};
vm.createContext(sandboxChrome);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voz.js'), 'utf8'), sandboxChrome);
const htmlDisponivel = sandboxChrome.botaoOuvir('Texto do projeto');
assert.ok(!htmlDisponivel.includes('disabled'), 'com voz pt-BR o Ouvir não pode nascer desabilitado');
assert.ok(htmlDisponivel.includes('🔊 Ouvir'), 'rótulo normal do Ouvir com voz pt-BR');

// --- Cenários de detecção antecipada (Brave, registro local, Chrome) ---
function fakeLocalStorage(inicial) {
  const dados = new Map(Object.entries(inicial || {}));
  return {
    getItem: (k) => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    _dados: dados,
  };
}

// Monta um navegador simulado com um campo de texto e um botão
// "Ouvir os itens" (data-ouvir-itens, como o bloco único cria).
function montarNavegador({ brave, registro, vozes }) {
  const campo = fakeCampo('descricao', 'TEXTAREA', '', false);
  const botaoOuvirItens = fakeBotao();
  botaoOuvirItens.dataset = { ouvirItens: '1', rotuloOuvir: 'Ouvir os itens' };
  botaoOuvirItens.textContent = '🔊 Ouvir os itens';
  const ouvintesLocal = {};
  const alertas = [];
  const instancias = [];
  class ReconhecimentoFake {
    constructor() { instancias.push(this); }
    start() {}
    stop() { if (this.onend) this.onend(); }
  }
  const sb = {
    console,
    escapeHtml: sandbox.escapeHtml,
    setTimeout: () => 0,
    localStorage: fakeLocalStorage(registro),
    navigator: brave ? { brave: { isBrave: () => Promise.resolve(true) } } : {},
    window: {
      SpeechRecognition: ReconhecimentoFake,
      speechSynthesis: { getVoices: () => vozes, cancel() {}, speak() {} },
    },
    document: {
      body: {},
      querySelectorAll(seletor) {
        return seletor.startsWith('[data-falar]') ? [botaoOuvirItens] : [campo];
      },
      createElement() { return fakeBotao(); },
      addEventListener(ev, fn) { (ouvintesLocal[ev] = ouvintesLocal[ev] || []).push(fn); },
    },
    MutationObserver: class { observe() {} },
    Event: class { constructor() {} },
    alert: (msg) => alertas.push(msg),
  };
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'voz.js'), 'utf8'), sb);
  (ouvintesLocal.DOMContentLoaded || []).forEach((fn) => fn());
  return { sb, campo, botaoVoz: campo.botoes[0], botaoOuvirItens, alertas, instancias };
}

const vozesPtBR = [{ lang: 'en-US' }, { lang: 'pt-BR' }];

(async () => {
  // 9. Brave detectado: mesmo expondo SpeechRecognition e listando voz
  // pt-BR, o botão nasce neutro enquanto isBrave() resolve e assume
  // "🎙 Gravar" sem nunca mostrar "Falar"; "Ouvir os itens" desabilita.
  const braveNav = montarNavegador({ brave: true, vozes: vozesPtBR });
  assert.strictEqual(braveNav.botaoVoz.textContent, '🎙 Preparando…',
    'enquanto detecta o Brave, o botão nasce neutro (sem piscar Falar→Gravar)');
  assert.strictEqual(braveNav.botaoVoz.disabled, true, 'botão neutro nasce desabilitado');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.strictEqual(braveNav.botaoVoz.textContent, '🎙 Gravar', 'no Brave o botão nasce Gravar');
  assert.strictEqual(braveNav.botaoVoz.dataset.modo, 'gravacao');
  assert.strictEqual(braveNav.botaoVoz.disabled, false);
  assert.strictEqual(braveNav.botaoOuvirItens.disabled, true, 'Ouvir os itens desabilitado no Brave');
  assert.ok(braveNav.botaoOuvirItens.textContent.includes('indisponível neste navegador'));
  assert.ok(braveNav.sb.botaoOuvir('Texto').includes('disabled'), 'Ouvir novo já nasce desabilitado no Brave');
  // Clicar vai direto para a gravação: nenhum SpeechRecognition criado e
  // nenhuma mensagem de não-suporte (o alerta aqui é o do MediaRecorder
  // ausente na simulação, pedindo para digitar).
  braveNav.botaoVoz.click();
  assert.strictEqual(braveNav.instancias.length, 0, 'no Brave o ditado nem é tentado');
  assert.ok(!braveNav.alertas.some((m) => m.includes('não funciona neste navegador') || m.includes('não aceita o ditado')),
    'sem mensagem de não-suporte no caminho do Brave');

  // 10. Registro local de falha (navegador desconhecido que já falhou):
  // nasce "🎙 Gravar" e "Ouvir" desabilitado, sem esperar detecção.
  const registroNav = montarNavegador({
    vozes: vozesPtBR,
    registro: { 'prosperidade-ditado-falhou': '1', 'prosperidade-ouvir-falhou': '1' },
  });
  assert.strictEqual(registroNav.botaoVoz.textContent, '🎙 Gravar', 'com registro de falha nasce Gravar');
  assert.strictEqual(registroNav.botaoVoz.dataset.modo, 'gravacao');
  assert.strictEqual(registroNav.botaoOuvirItens.disabled, true, 'com registro de falha o Ouvir desabilita');
  assert.ok(registroNav.botaoOuvirItens.textContent.includes('indisponível neste navegador'));

  // 11. Chrome simulado com voz pt-BR: "🎙 Falar" e "Ouvir" habilitados.
  const chromeNav = montarNavegador({ vozes: vozesPtBR });
  assert.strictEqual(chromeNav.botaoVoz.textContent, '🎙 Falar', 'no Chrome nasce Falar');
  assert.strictEqual(chromeNav.botaoVoz.disabled, false);
  assert.strictEqual(chromeNav.botaoOuvirItens.disabled, false, 'Ouvir os itens habilitado no Chrome');
  assert.strictEqual(chromeNav.botaoOuvirItens.textContent, '🔊 Ouvir os itens');

  // 12. Falha de ditado em navegador não detectado: troca para Gravar,
  // grava o registro local e as próximas visitas já nascem certas.
  chromeNav.botaoVoz.click();
  assert.strictEqual(chromeNav.instancias.length, 1, 'no Chrome o ditado é tentado');
  chromeNav.instancias[0].onerror({ error: 'network' });
  assert.strictEqual(chromeNav.botaoVoz.textContent, '🎙 Gravar', 'após a falha vira Gravar');
  assert.strictEqual(chromeNav.sb.localStorage.getItem('prosperidade-ditado-falhou'), '1',
    'a falha fica registrada neste navegador');

  console.log('Teste voz headless OK: botões nos campos, ditado como novo item por linha nas listas, texto livre na caixa do bloco único, Ouvir honesto sem voz pt-BR e detecção antecipada (Brave/registro local nascem Gravar e Ouvir desabilitado; Chrome nasce Falar e Ouvir habilitado).');
})().catch((e) => { console.error(e); process.exit(1); });
