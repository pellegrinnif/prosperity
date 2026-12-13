// Teste do vigia de alterações (public/alteracoes.js): o botão
// "Salvar alterações" nasce desabilitado, habilita quando o estado
// difere do carregado e desabilita de novo ao voltar ao original.
// Rode com: node test/alteracoes.test.js
const assert = require('node:assert');
const { serializarEstado, estadoAlterado, vigiarAlteracoes } =
  require('../public/alteracoes.js');

// --- Comparação pura de estados ---
const base = serializarEstado({ nome: 'Fernando', itens: ['canto'], lat: -20.8 });
assert.strictEqual(estadoAlterado(base, { nome: 'Fernando', itens: ['canto'], lat: -20.8 }), false,
  'estado igual ao carregado não é alteração');
assert.strictEqual(estadoAlterado(base, { nome: 'Fernando Neto', itens: ['canto'], lat: -20.8 }), true,
  'texto alterado é alteração');
assert.strictEqual(estadoAlterado(base, { nome: 'Fernando', itens: [], lat: -20.8 }), true,
  'chip removido é alteração');
assert.strictEqual(estadoAlterado(base, { nome: 'Fernando', itens: ['canto', 'ator'], lat: -20.8 }), true,
  'chip acrescentado (Organizar) é alteração');
assert.strictEqual(estadoAlterado(base, { nome: 'Fernando', itens: ['canto'], lat: -20.81 }), true,
  'pino movido é alteração');
assert.strictEqual(estadoAlterado(serializarEstado(null), null), false);
assert.strictEqual(estadoAlterado(serializarEstado({ a: null }), { a: '' }), true,
  'null e vazio são estados diferentes (a tela normaliza antes, se quiser)');

// --- Vigia com formulário/botão simulados ---
function fakeFormulario() {
  return {
    _handlers: {},
    addEventListener(ev, fn) { (this._handlers[ev] = this._handlers[ev] || []).push(fn); },
    disparar(ev) { (this._handlers[ev] || []).forEach((fn) => fn()); },
  };
}

const estado = { titulo: 'Ação de Natal', itens: ['cantores'] };
const form = fakeFormulario();
const botao = { disabled: false };
const vigia = vigiarAlteracoes(form, botao, () => JSON.parse(JSON.stringify(estado)));

assert.strictEqual(botao.disabled, true, 'botão nasce desabilitado antes de carregar');
form.disparar('input');
assert.strictEqual(botao.disabled, true, 'sem base registrada, nada habilita');

vigia.registrarBase();
assert.strictEqual(botao.disabled, true, 'recém-carregado: desabilitado');

estado.titulo = 'Ação de Natal 2026';
vigia.verificar();
assert.strictEqual(botao.disabled, false, 'alterou o título: habilita');

estado.titulo = 'Ação de Natal';
vigia.verificar();
assert.strictEqual(botao.disabled, true, 'voltou ao original: desabilita de novo');

estado.itens = [];
vigia.verificar();
assert.strictEqual(botao.disabled, false, 'removeu chip: habilita');

// Depois de salvar, a nova base é o estado salvo.
vigia.registrarBase();
assert.strictEqual(botao.disabled, true, 'após salvar: desabilitado até mudar de novo');
estado.itens = ['cantores'];
vigia.verificar();
assert.strictEqual(botao.disabled, false, 'mudou em relação ao salvo: habilita');

// Eventos do formulário disparam a verificação (assíncrona, via setTimeout).
estado.itens = [];
form.disparar('pp-alterado');
setTimeout(() => {
  assert.strictEqual(botao.disabled, true, 'evento pp-alterado reverifica e desabilita');
  console.log('alteracoes.test.js: todos os testes passaram.');
}, 10);
