// Teste do mapa curado de CBO (sem banco, sem rede).
// Rode com: node test/cbo.test.js
const assert = require('node:assert');
const { sugerirCBO, classificarItens } = require('../src/utils/cbo');

function codigoDe(texto) {
  const s = sugerirCBO(texto);
  return s ? s.codigo : null;
}

// Códigos confirmados na CBO 2002 (fontes no README.md).
assert.strictEqual(codigoDe('pedreiro'), '7152-10');
assert.strictEqual(codigoDe('Pedreiro'), '7152-10');
assert.strictEqual(codigoDe('pintor'), '7166-10');
assert.strictEqual(codigoDe('pintora'), '7166-10');
assert.strictEqual(codigoDe('pintora de obras'), '7166-10');
assert.strictEqual(codigoDe('jardineira'), '6220-10');
assert.strictEqual(codigoDe('cozinheira'), '5132-05');
assert.strictEqual(codigoDe('cozinheiro geral'), '5132-05');
assert.strictEqual(codigoDe('auxiliar de cozinha'), '5135-05');
assert.strictEqual(codigoDe('eletricista'), '7156-10');
assert.strictEqual(codigoDe('encanador'), '7241-10');
assert.strictEqual(codigoDe('encanadora'), '7241-10');
assert.strictEqual(codigoDe('costureira'), '7632-10');
assert.strictEqual(codigoDe('costureiro'), '7632-10');
assert.strictEqual(codigoDe('carpinteiro'), '7155-05');
assert.strictEqual(codigoDe('servente de obras'), '7170-20');
assert.strictEqual(codigoDe('bióloga'), '2211-05');
assert.strictEqual(codigoDe('nutricionista'), '2237-10');

// Sem correspondência segura: ficam sem código (nunca se inventa um).
assert.strictEqual(codigoDe('professor'), null); // CBO não tem um código genérico: varia por nível/área
assert.strictEqual(codigoDe('pintura'), null); // competência, não ocupação
assert.strictEqual(codigoDe('alvenaria'), null);
assert.strictEqual(codigoDe('culinária'), null);
assert.strictEqual(codigoDe(''), null);
assert.strictEqual(codigoDe(null), null);

// classificarItens: mantém o texto original e marca a origem.
const lista = classificarItens(['pedreiro', 'professor', '  pintora  ']);
assert.deepStrictEqual(lista[0], {
  texto_original: 'pedreiro',
  texto_norm: 'pedreiro',
  cbo_codigo: '7152-10',
  cbo_titulo: 'Pedreiro',
  origem_classificacao: 'mapa',
});
assert.strictEqual(lista[1].cbo_codigo, null);
assert.strictEqual(lista[1].origem_classificacao, null);
assert.strictEqual(lista[2].texto_original, 'pintora');
assert.strictEqual(lista[2].cbo_codigo, '7166-10');

console.log('Teste CBO OK: mapa curado e itens sem correspondência.');
