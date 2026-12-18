const assert = require('assert');
const { cosseno, textoDoProjeto, hashTexto } = require('../src/utils/embeddings');
assert.strictEqual(Math.round(cosseno([1, 0], [1, 0]) * 100) / 100, 1);
assert.strictEqual(cosseno([1, 0], [0, 1]), 0);
assert.ok(cosseno([1, 1], [1, 0.9]) > 0.99);
assert.strictEqual(cosseno(null, [1]), 0);
const texto = textoDoProjeto({
  titulo: 'Bordado para todos', descricao: 'Ensino bordado para principiantes',
  habilidades_necessarias: ['bordadeira'], recursos_necessarios: ['linhas'],
  bairro: 'Centro', cidade: 'São José do Rio Preto', uf: 'SP',
});
assert.ok(texto.includes('Ensino bordado') && texto.includes('São José do Rio Preto'));
assert.strictEqual(hashTexto(texto), hashTexto(texto));
assert.notStrictEqual(hashTexto(texto), hashTexto(texto + 'x'));
console.log('Teste embeddings OK: cosseno, texto do projeto e hash.');
