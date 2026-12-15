// Botão "Entrar com o Google" (Google Identity Services), compartilhado
// pelas telas de login e cadastro. O servidor confirma a credencial
// (src/utils/google.js); aqui só buscamos a configuração e, com a
// credencial em mãos, pedimos o token da plataforma e entramos.
// Sem GOOGLE_CLIENT_ID no servidor, o botão não aparece — no lugar vai
// um aviso discreto, para o teste no Dell deixar claro o que falta.
function ativarLoginGoogle(opcoes) {
  const container = document.getElementById(opcoes.containerId);
  if (!container) return;
  const obterConsentimentos = opcoes.obterConsentimentos || null;
  const aoEntrar = opcoes.aoEntrar || function () { window.location.href = '/index.html'; };

  function mostrarAviso(texto) {
    container.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = texto;
    container.appendChild(p);
  }

  async function entrarComCredencial(respostaGoogle) {
    try {
      const corpo = { credencial: respostaGoogle.credential };
      if (obterConsentimentos) corpo.consentimentos = obterConsentimentos();
      const dados = await api('/auth/google', {
        method: 'POST',
        body: JSON.stringify(corpo),
      });
      guardarToken(dados.token);
      aoEntrar(dados);
    } catch (err) {
      if (typeof mostrarErro === 'function') mostrarErro('erro', err.message);
    }
  }

  (async function () {
    let config;
    try {
      config = await api('/auth/google/config');
    } catch (err) {
      mostrarAviso('Login com o Google indisponível agora.');
      return;
    }
    if (!config.habilitado || !config.clientId) {
      mostrarAviso('O login com o Google ainda não foi configurado no servidor (GOOGLE_CLIENT_ID). Por enquanto, use e-mail e senha.');
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = function () {
      try {
        google.accounts.id.initialize({
          client_id: config.clientId,
          callback: entrarComCredencial,
        });
        container.innerHTML = '';
        google.accounts.id.renderButton(container, {
          theme: 'outline',
          size: 'large',
          text: obterConsentimentos ? 'signup_with' : 'signin_with',
          shape: 'rectangular',
          width: 280,
        });
      } catch (err) {
        mostrarAviso('Não foi possível carregar o botão do Google. Use e-mail e senha.');
      }
    };
    script.onerror = function () {
      mostrarAviso('Não foi possível carregar o botão do Google (sem internet?). Use e-mail e senha.');
    };
    document.head.appendChild(script);
  })();
}
