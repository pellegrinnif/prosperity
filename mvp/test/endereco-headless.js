// Teste headless do public/endereco.js (sem navegador): regressão do
// bug de 15 dez 2026 — projeto salvo com pino na Avenida Nadima Damha
// (Região da Represa) reabria com o endereço da casa no textbox, porque
// a geolocalização automática (permissão já concedida) respondia DEPOIS
// do definir() com o endereço salvo e sobrescrevia pino e texto.
// Rode com: node test/endereco-headless.js
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fakeEl() {
  return {
    value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
    classList: { add() {}, toggle() {} },
    addEventListener() {},
    setAttribute() {}, removeAttribute() {},
    querySelectorAll() { return []; },
    dispatchEvent() {},
  };
}

const input = fakeEl();
const lista = fakeEl();
const status = fakeEl();
const mapaEl = fakeEl();
const btnLocalizar = fakeEl();
const container = fakeEl();
container.querySelector = (sel) => {
  if (sel === 'input') return input;
  if (sel === '.endereco-resultados') return lista;
  if (sel === '.endereco-status') return status;
  if (sel === '.endereco-mapa') return mapaEl;
  if (sel === '.endereco-localizar') return btnLocalizar;
  return fakeEl();
};

// Geolocalização concedida, mas a resposta chega tarde (callback guardado).
let callbackGeo = null;
const sandbox = {
  console,
  escapeHtml: (s) => String(s),
  setTimeout, clearTimeout,
  CustomEvent: class { constructor(tipo) { this.type = tipo; } },
  window: { matchMedia: () => ({ matches: false }) },
  document: { getElementById: () => container },
  navigator: {
    permissions: { query: () => Promise.resolve({ state: 'granted' }) },
    geolocation: {
      getCurrentPosition(ok) { callbackGeo = ok; },
    },
  },
  // Reverso simulado: endereço da casa (Jardim João Paulo II).
  api: async () => ({
    resultado: {
      endereco: 'Avenida Aniz Ali Haidar, Jardim João Paulo II - São José do Rio Preto/SP - 15053-470',
      bairro: 'Jardim João Paulo II', cidade: 'São José do Rio Preto', uf: 'SP',
      latitude: -20.85, longitude: -49.39,
    },
  }),
};
vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'public', 'endereco.js'), 'utf8'),
  sandbox
);

(async () => {
  const campo = sandbox.ativarCampoEndereco({ containerId: 'endereco', rotulo: 'Endereço' });
  // Deixa a promise da permissão resolver: a localização automática
  // dispara e fica aguardando a resposta da geolocalização.
  await new Promise((r) => setImmediate(r));
  assert.ok(callbackGeo, 'geolocalização automática deveria ter sido pedida');

  // A tela carrega o projeto salvo (Região da Represa) ANTES de a
  // geolocalização responder.
  const salvo = {
    endereco_texto: 'Avenida Nadima Damha, Região da Represa - São José do Rio Preto/SP',
    bairro: 'Região da Represa',
    cidade: 'São José do Rio Preto',
    uf: 'SP',
    latitude: -20.83,
    longitude: -49.42,
    localizacao_texto: 'Região da Represa, São José do Rio Preto/SP',
  };
  campo.definir(salvo);
  assert.strictEqual(input.value, salvo.endereco_texto);

  // Agora a geolocalização responde com a casa: NÃO pode sobrescrever.
  callbackGeo({ coords: { latitude: -20.85, longitude: -49.39 } });
  await new Promise((r) => setImmediate(r));

  assert.strictEqual(input.value, salvo.endereco_texto, 'textbox mantém o endereço salvo');
  const dados = campo.obter();
  assert.strictEqual(dados.endereco_texto, salvo.endereco_texto);
  assert.strictEqual(dados.bairro, 'Região da Represa');
  assert.strictEqual(dados.cidade, 'São José do Rio Preto');
  assert.strictEqual(dados.uf, 'SP');
  assert.strictEqual(dados.latitude, -20.83);
  assert.strictEqual(dados.longitude, -49.42);
  assert.strictEqual(dados.localizacao_texto, 'Região da Represa, São José do Rio Preto/SP');

  console.log('Teste endereco-headless OK: localização automática não sobrescreve endereço salvo.');
})().catch((e) => { console.error(e); process.exit(1); });
