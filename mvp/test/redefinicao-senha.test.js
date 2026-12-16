const assert = require('assert');
const { gerarTokenRedefinicao, hashToken, expiracao, VALIDADE_MS } =
  require('../src/utils/redefinicao-senha');

const t1 = gerarTokenRedefinicao();
const t2 = gerarTokenRedefinicao();
assert.strictEqual(t1.length, 64);
assert.notStrictEqual(t1, t2);
assert.strictEqual(hashToken(t1), hashToken(t1));
assert.notStrictEqual(hashToken(t1), t1);
assert.strictEqual(expiracao(new Date(0)).getTime(), VALIDADE_MS);
console.log('Teste redefinição de senha OK: token aleatório, hash e validade de 1 hora.');
