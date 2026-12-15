// Testes do login com Google: validação do payload do tokeninfo
// (aud, expiração, e-mail verificado) — sem rede.
const assert = require('assert');
const { validarPayloadGoogle } = require('../src/utils/google');

const CLIENT = '123.apps.googleusercontent.com';
const AGORA = 1700000000;
const base = {
  aud: CLIENT,
  exp: AGORA + 600,
  email_verified: 'true',
  sub: '10769150350006150715113082367',
  email: 'Maria.Silva@Gmail.com',
  name: 'Maria Silva',
};

// Payload bom: aceita, normaliza e-mail e usa o nome do Google.
assert.deepStrictEqual(validarPayloadGoogle(base, CLIENT, AGORA), {
  ok: true,
  sub: '10769150350006150715113082367',
  email: 'maria.silva@gmail.com',
  nome: 'Maria Silva',
});

// email_verified como boolean true (o tokeninfo pode devolver assim).
assert.strictEqual(validarPayloadGoogle({ ...base, email_verified: true }, CLIENT, AGORA).ok, true);

// aud de outro aplicativo: recusar (token de outro app não entra aqui).
assert.strictEqual(validarPayloadGoogle({ ...base, aud: 'outro-app' }, CLIENT, AGORA).ok, false);

// Expirado ou sem exp: recusar.
assert.strictEqual(validarPayloadGoogle({ ...base, exp: AGORA - 1 }, CLIENT, AGORA).ok, false);
assert.strictEqual(validarPayloadGoogle({ ...base, exp: 'abc' }, CLIENT, AGORA).ok, false);

// E-mail não verificado: recusar (vincular por e-mail exige verificação).
assert.strictEqual(validarPayloadGoogle({ ...base, email_verified: 'false' }, CLIENT, AGORA).ok, false);

// Sem sub ou sem e-mail: recusar.
assert.strictEqual(validarPayloadGoogle({ ...base, sub: '' }, CLIENT, AGORA).ok, false);
assert.strictEqual(validarPayloadGoogle({ ...base, email: '' }, CLIENT, AGORA).ok, false);

// Sem nome no payload: usa a parte antes do @ (nunca inventa nome completo).
const semNome = validarPayloadGoogle({ ...base, name: '' }, CLIENT, AGORA);
assert.strictEqual(semNome.ok, true);
assert.strictEqual(semNome.nome, 'maria.silva');

// Payload ausente/estranho: recusar sem quebrar.
assert.strictEqual(validarPayloadGoogle(null, CLIENT, AGORA).ok, false);
assert.strictEqual(validarPayloadGoogle('texto', CLIENT, AGORA).ok, false);

console.log('google.test.js: OK');
