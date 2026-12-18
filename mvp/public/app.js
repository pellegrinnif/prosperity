// Helpers do frontend da Plataforma Prosperidade (sem build, sem CDN).
const API = '/api';

// --- Token (localStorage) ---
function guardarToken(token) { localStorage.setItem('pp_token', token); }
function lerToken() { return localStorage.getItem('pp_token'); }
function removerToken() { localStorage.removeItem('pp_token'); }
function estaLogado() { return !!lerToken(); }

function sair() {
  removerToken();
  window.location.href = '/index.html';
}

// --- Chamadas à API ---
async function api(caminho, opcoes = {}) {
  // Com FormData (upload de imagem), o navegador define o Content-Type
  // com o boundary do multipart — não forçar JSON nesse caso.
  const ehFormData = typeof FormData !== 'undefined' && opcoes.body instanceof FormData;
  const headers = { ...(ehFormData ? {} : { 'Content-Type': 'application/json' }), ...(opcoes.headers || {}) };
  const token = lerToken();
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(API + caminho, { ...opcoes, headers });
  let dados = {};
  try { dados = await res.json(); } catch (e) { /* corpo vazio */ }
  if (!res.ok) {
    throw new Error(dados.erro || ('Erro ' + res.status));
  }
  return dados;
}

// --- Utilidades ---
function escapeHtml(texto) {
  return String(texto ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatarDistancia(km) {
  if (km === null || km === undefined) return '';
  if (km < 1) return Math.round(km * 1000) + ' m';
  return km.toFixed(2).replace('.', ',') + ' km';
}

function formatarData(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// Converte o conteúdo de um campo (linhas ou vírgulas) em array.
function campoParaLista(valor) {
  return String(valor || '').split(/[,\n;]+/).map((v) => v.trim()).filter(Boolean);
}

// Exige login: se não estiver logado, volta para a página de login.
async function exigirLogin() {
  if (!estaLogado()) {
    window.location.href = '/login.html';
    return null;
  }
  try {
    const { usuario } = await api('/users/me');
    return usuario;
  } catch (e) {
    removerToken();
    window.location.href = '/login.html';
    return null;
  }
}

// Monta o cabeçalho comum (navegação conforme o login).
function montarCabecalho() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  if (estaLogado()) {
    nav.innerHTML =
      '<a href="/index.html">Início</a>' +
      '<a href="/projetos.html"><span class="rotulo-longo">Consultar projetos</span><span class="rotulo-curto">Consultar</span></a>' +
      // Rótulo curto só no celular (CSS troca): com os cinco itens
      // numa linha só, "Criar projeto"/"Meu perfil" não cabiam e o
      // Sair caía sozinho na linha de baixo (13 dez 2026).
      '<a href="/novo-projeto.html"><span class="rotulo-longo">Criar projeto</span><span class="rotulo-curto">Criar</span></a>' +
      '<a href="/perfil.html"><span class="rotulo-longo">Meu perfil</span><span class="rotulo-curto">Perfil</span></a>' +
      '<a href="/notificacoes.html" id="nav-avisos" aria-label="Avisos">🔔<span id="avisos-contador" class="avisos-contador" style="display:none"></span></a>' +
      '<button type="button" onclick="sair()">Sair</button>';
    atualizarContadorAvisos();
  } else {
    nav.innerHTML =
      '<a href="/index.html">Início</a>' +
      '<a href="/projetos.html">Consultar projetos</a>' +
      '<a href="/login.html">Entrar</a>' +
      '<a href="/cadastro.html">Cadastrar</a>';
  }
}

// Contador de avisos não lidos no cabeçalho (15 dez 2026). Falha em
// silêncio: aviso nunca pode quebrar a navegação.
async function atualizarContadorAvisos() {
  const selo = document.getElementById('avisos-contador');
  if (!selo || !estaLogado()) return;
  try {
    const { nao_lidas } = await api('/notificacoes/nao-lidas');
    if (nao_lidas > 0) {
      selo.textContent = nao_lidas > 99 ? '99+' : String(nao_lidas);
      selo.style.display = 'inline-block';
    } else {
      selo.style.display = 'none';
    }
  } catch (e) { /* sem contador, sem problema */ }
}

function mostrarErro(id, mensagem) {
  const el = document.getElementById(id);
  if (el) el.textContent = mensagem;
}

document.addEventListener('DOMContentLoaded', montarCabecalho);

// --- Imagem do projeto ---
// Sem imagem enviada, mostra a imagem padrão da plataforma.
function imagemDoProjeto(projeto) {
  return (projeto && projeto.imagem_path) || '/imagem-padrao.svg';
}

function imgProjeto(projeto, classe) {
  return '<img class="' + (classe || 'img-projeto') + '" src="' + escapeHtml(imagemDoProjeto(projeto)) +
    '" alt="Imagem do projeto ' + escapeHtml((projeto && projeto.titulo) || '') + '" loading="lazy">';
}
