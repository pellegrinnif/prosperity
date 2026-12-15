// Login com Google (incremento de 15 dez 2026, próximo da sequência
// aprovada): verificação do token de identidade (id_token) emitido pelo
// Google Identity Services, sem dependência nova. O navegador recebe a
// credencial do Google e o servidor confirma os dados em
// https://oauth2.googleapis.com/tokeninfo antes de criar/vincular conta.
//
// Regras (piloto):
// - GOOGLE_CLIENT_ID ausente no .env = login Google desabilitado; o
//   cadastro/login por e-mail e senha seguem como sempre.
// - O payload precisa ter aud == GOOGLE_CLIENT_ID, exp no futuro,
//   email_verified e sub/e-mail presentes. Qualquer divergência = 401.
// - Vincular por e-mail só acontece com e-mail verificado pelo Google e
//   aud conferido (a conta Google é a prova de posse do e-mail).

function clientIdGoogle() {
  return (process.env.GOOGLE_CLIENT_ID || '').trim();
}

function googleHabilitado() {
  return clientIdGoogle().length > 0;
}

// Validação pura do payload do tokeninfo (testável sem rede).
// Retorna { ok: true, sub, email, nome } ou { ok: false, erro }.
function validarPayloadGoogle(payload, clientId, agoraSegundos) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, erro: 'Resposta inválida do Google.' };
  }
  if (clientId && payload.aud !== clientId) {
    return { ok: false, erro: 'Token não pertence a esta aplicação.' };
  }
  const exp = Number(payload.exp);
  const agora = Number(agoraSegundos || Math.floor(Date.now() / 1000));
  if (!Number.isFinite(exp) || exp <= agora) {
    return { ok: false, erro: 'Token do Google expirado.' };
  }
  const verificado = payload.email_verified === true || payload.email_verified === 'true';
  if (!verificado) {
    return { ok: false, erro: 'E-mail da conta Google não verificado.' };
  }
  const sub = String(payload.sub || '').trim();
  const email = String(payload.email || '').trim().toLowerCase();
  if (!sub || !email || !email.includes('@')) {
    return { ok: false, erro: 'Token do Google sem identificação completa.' };
  }
  const nome = String(payload.name || '').trim();
  return { ok: true, sub, email, nome: nome || email.split('@')[0] };
}

// Confirma a credencial junto ao Google e devolve o payload validado.
async function verificarCredencialGoogle(credencial) {
  const clientId = clientIdGoogle();
  if (!clientId) {
    const erro = new Error('Login com Google não configurado no servidor.');
    erro.codigo = 'google_desabilitado';
    throw erro;
  }
  if (!credencial || typeof credencial !== 'string' || credencial.length > 8192) {
    const erro = new Error('Credencial do Google inválida.');
    erro.codigo = 'credencial_invalida';
    throw erro;
  }
  const url = 'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credencial);
  let resposta;
  try {
    resposta = await fetch(url);
  } catch (err) {
    const erro = new Error('Não foi possível confirmar o login com o Google agora.');
    erro.codigo = 'google_indisponivel';
    throw erro;
  }
  if (!resposta.ok) {
    const erro = new Error('Token do Google inválido ou expirado.');
    erro.codigo = 'credencial_invalida';
    throw erro;
  }
  const payload = await resposta.json();
  const validacao = validarPayloadGoogle(payload, clientId);
  if (!validacao.ok) {
    const erro = new Error(validacao.erro);
    erro.codigo = 'credencial_invalida';
    throw erro;
  }
  return validacao;
}

module.exports = {
  clientIdGoogle,
  googleHabilitado,
  validarPayloadGoogle,
  verificarCredencialGoogle,
};
