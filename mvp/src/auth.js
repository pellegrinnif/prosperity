// Middleware de autenticação JWT.
// Lê o cabeçalho Authorization: Bearer <token>, verifica o token com o
// segredo JWT_SECRET e coloca o id do usuário em req.usuarioId.
// Responde 401 quando o token está ausente ou é inválido.
const jwt = require('jsonwebtoken');

function autenticar(req, res, next) {
  const cabecalho = req.headers.authorization || '';
  const token = cabecalho.startsWith('Bearer ') ? cabecalho.slice(7) : null;
  if (!token) {
    return res.status(401).json({ erro: 'Autenticação necessária.' });
  }
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET || 'segredo-padrao-inseguro');
    req.usuarioId = payload.id;
    return next();
  } catch (err) {
    return res.status(401).json({ erro: 'Token inválido ou expirado.' });
  }
}

module.exports = { autenticar };
