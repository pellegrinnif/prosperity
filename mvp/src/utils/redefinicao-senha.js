// Esqueci minha senha (16 dez 2026): token aleatório de uso único,
// guardado no banco só como hash SHA-256, válido por 1 hora.
const crypto = require('crypto');

const VALIDADE_MS = 60 * 60 * 1000;

function gerarTokenRedefinicao() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function expiracao(agora = new Date()) {
  return new Date(agora.getTime() + VALIDADE_MS);
}

module.exports = { VALIDADE_MS, gerarTokenRedefinicao, hashToken, expiracao };
