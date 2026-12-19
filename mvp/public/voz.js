// Voz e escuta da Plataforma Prosperidade.
// Falar (leitura): speechSynthesis em pt-BR. Nem todo navegador tem voz
// em português (o Brave, por exemplo, não tem): sem voz pt-BR, o botão
// "Ouvir" nasce desabilitado e explica, em vez de clicar e nada acontecer.
// Ditar: SpeechRecognition/webkitSpeechRecognition em pt-BR — na prática
// só funciona no Chrome/Edge (no Brave ele falha com erro "network").
// Quando o reconhecimento não existe ou falha assim, o botão vira
// "🎙 Gravar": a pessoa grava a voz (MediaRecorder, qualquer navegador)
// e o servidor transcreve (POST /api/transcrever). Se a transcrição
// também falhar, avisa e a digitação continua valendo.
//
// Detecção ANTES de mostrar o botão (13 dez 2026, a pedido do Fernando
// testando no Brave): o Brave expõe webkitSpeechRecognition, mas o
// ditado falha porque depende de serviço do Google, e a leitura em voz
// também não produz áudio útil. Então este arquivo é a fonte única de
// verdade para "pode ditar?" e "pode ouvir?", usada por todas as telas
// (inclusive o bloco único do extracao.js):
//   - Brave detectado (navigator.brave.isBrave) ou falha já observada
//     neste navegador (registro no localStorage): o botão de voz já
//     nasce "🎙 Gravar", sem passar por "Falar" nem por mensagem de
//     não-suporte, e o "Ouvir" já nasce desabilitado e explicando.
//   - Como isBrave() é assíncrono, enquanto a detecção não resolve o
//     botão nasce neutro e desabilitado ("🎙 Preparando…") por um
//     instante, em vez de piscar de "Falar" para "Gravar".

const CHAVE_DITADO_FALHOU = 'prosperidade-ditado-falhou';
const CHAVE_OUVIR_FALHOU = 'prosperidade-ouvir-falhou';

function registroLocal(chave) {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(chave) === '1';
  } catch (e) { return false; }
}

function gravarRegistroLocal(chave) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(chave, '1');
  } catch (e) { /* sem localStorage, a detecção do Brave continua valendo */ }
}

// null = ainda verificando (só quando há como detectar), true/false depois.
let ehBrave = false;

function detectarBrave() {
  if (typeof navigator === 'undefined' || !navigator.brave ||
      typeof navigator.brave.isBrave !== 'function') {
    ehBrave = false;
    return;
  }
  ehBrave = null;
  navigator.brave.isBrave()
    .then((resultado) => { ehBrave = !!resultado; aoResolverDeteccao(); })
    .catch(() => { ehBrave = false; aoResolverDeteccao(); });
}

// "Pode ditar?" — true, false, ou null enquanto a detecção do Brave
// não resolveu (aí o botão fica neutro por um instante).
function ditadoDisponivel() {
  if (registroLocal(CHAVE_DITADO_FALHOU)) return false;
  if (!temReconhecimentoDeVoz()) return false;
  if (ehBrave === true) return false;
  if (ehBrave === null) return null;
  return true;
}

let reconhecimentoAtivo = null;
let gravacaoAtiva = null;

function vozPtBR() {
  if (!('speechSynthesis' in window)) return null;
  const vozes = window.speechSynthesis.getVoices();
  return vozes.find((v) => v.lang && v.lang.toLowerCase().startsWith('pt-br'))
      || vozes.find((v) => v.lang && v.lang.toLowerCase().startsWith('pt'))
      || null;
}

// Estado da leitura em voz: null = ainda verificando (vozes do
// navegador e/ou detecção do Brave), true = há voz em português e ela
// funciona aqui, false = não funciona (ex.: Brave, sem voz pt-BR ou
// falha de leitura já observada neste navegador).
let ouvirDisponivel = null;
let decisaoVozes = null; // o que a lista de vozes do navegador diz
let vozServidor = null; // null = verificando, true/false depois (16 dez 2026)
const TITULO_OUVIR_INDISPONIVEL = 'A leitura em voz em português não está disponível neste navegador. Ela funciona no Google Chrome.';

// "Pode ouvir?" — uma decisão só, combinando Brave, registro local de
// falha e a lista de vozes. Chamado sempre que uma dessas peças muda.
function recalcularOuvir() {
  // Voz gerada no servidor funciona em qualquer navegador: com ela
  // ligada, o "Ouvir" fica disponível mesmo no Brave.
  if (vozServidor === true) {
    ouvirDisponivel = true;
    atualizarBotoesOuvir();
    return;
  }
  if (ehBrave === true || registroLocal(CHAVE_OUVIR_FALHOU) || decisaoVozes === false) {
    ouvirDisponivel = false;
  } else if (ehBrave === null || decisaoVozes === null) {
    ouvirDisponivel = null;
  } else {
    ouvirDisponivel = true;
  }
  atualizarBotoesOuvir();
}

function atualizarBotoesOuvir() {
  // [data-falar]: botões "Ouvir" de texto exibido. [data-ouvir-itens]:
  // o "Ouvir os itens" do bloco único (extracao.js), que lê os chips —
  // ele escapou da detecção na fusão dos blocos justamente por não usar
  // data-falar; agora os dois passam pela mesma fonte de verdade.
  document.querySelectorAll('[data-falar], [data-ouvir-itens]').forEach((botao) => {
    if (!botao.dataset || (botao.dataset.falar === undefined && botao.dataset.ouvirItens === undefined)) return;
    if (ouvirDisponivel === false) {
      if (!botao.disabled) botao.disabled = true;
      const rotulo = '🔊 Ouvir indisponível neste navegador';
      if (botao.textContent !== rotulo) botao.textContent = rotulo;
      if (botao.title !== TITULO_OUVIR_INDISPONIVEL) botao.title = TITULO_OUVIR_INDISPONIVEL;
    } else if (ouvirDisponivel === true) {
      if (botao.disabled) botao.disabled = false;
      const rotulo = '🔊 ' + (botao.dataset.rotuloOuvir || 'Ouvir');
      if (botao.textContent !== rotulo) botao.textContent = rotulo;
      if (botao.title) botao.title = '';
    }
  });
}

// As vozes podem demorar um instante para carregar: espera o evento
// voiceschanged, com um prazo curto para decidir mesmo sem ele.
function verificarVozOuvir() {
  if (!('speechSynthesis' in window)) {
    decisaoVozes = false;
    recalcularOuvir();
    return;
  }
  const decidir = () => {
    decisaoVozes = !!vozPtBR();
    recalcularOuvir();
  };
  if (window.speechSynthesis.getVoices().length) { decidir(); return; }
  let decidido = false;
  const umaVez = () => { if (!decidido) { decidido = true; decidir(); } };
  if ('onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = umaVez;
  }
  setTimeout(umaVez, 1500);
}

let audioLeituraAtual = null;

async function falar(texto) {
  const limpo = String(texto || '').trim();
  if (!limpo) return;
  // Voz acolhedora do servidor primeiro; se falhar, voz do navegador.
  if (vozServidor === true) {
    try {
      pararFala();
      const resposta = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: limpo }),
      });
      if (!resposta.ok) throw new Error('tts ' + resposta.status);
      const url = URL.createObjectURL(await resposta.blob());
      audioLeituraAtual = new Audio(url);
      audioLeituraAtual.onended = () => URL.revokeObjectURL(url);
      await audioLeituraAtual.play();
      return;
    } catch (e) { /* cai para a voz do navegador abaixo */ }
  }
  if (!('speechSynthesis' in window) || ouvirDisponivel === false) {
    alert('A leitura em voz em português não está disponível neste navegador. Ela funciona no Google Chrome.');
    return;
  }
  window.speechSynthesis.cancel();
  const fala = new SpeechSynthesisUtterance(limpo);
  fala.lang = 'pt-BR';
  fala.rate = 1;
  const voz = vozPtBR();
  if (voz) fala.voice = voz;
  fala.onerror = (evento) => {
    // Falha de leitura observada neste navegador: registra para as
    // próximas visitas já nascerem com o "Ouvir" desabilitado.
    if (evento.error === 'interrupted' || evento.error === 'canceled') return;
    gravarRegistroLocal(CHAVE_OUVIR_FALHOU);
    recalcularOuvir();
    alert('A leitura em voz em português não está disponível neste navegador. Ela funciona no Google Chrome.');
  };
  window.speechSynthesis.speak(fala);
}

function pararFala() {
  if (audioLeituraAtual) { audioLeituraAtual.pause(); audioLeituraAtual = null; }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

async function verificarVozServidor() {
  try {
    const r = await fetch('/api/tts/config');
    const dados = await r.json();
    vozServidor = dados.habilitado === true;
  } catch (e) {
    vozServidor = false;
  }
  recalcularOuvir();
}

// Campos de lista (um item por linha ou separado por vírgula): o ditado
// acrescenta um NOVO item, nunca cola o texto no meio do item anterior.
// A lista é explícita (data-lista="1" no HTML) com os ids conhecidos como
// reserva. Exceção: a caixa do bloco único de habilidades/recursos
// (data-bloco-itens="1", 13 dez 2026) recebe o ditado como texto livre,
// acrescentado com espaço — quem separa em itens é a organização
// automática do bloco (extracao.js), disparada pelo evento
// 'pp-texto-falado' que inserirTextoFalado emite no campo.
const CAMPOS_LISTA = new Set([
  'habilidades', 'recursos',
  'habilidades_necessarias', 'recursos_necessarios',
]);

function ehCampoDeLista(campo) {
  if (campo.dataset.blocoItens === '1') return false;
  return campo.dataset.lista === '1' || CAMPOS_LISTA.has(campo.id);
}

function rotuloBotaoFalar(campo) {
  return ehCampoDeLista(campo) ? '🎙 Falar item' : '🎙 Falar';
}

function rotuloBotaoGravar(campo) {
  return ehCampoDeLista(campo) ? '🎙 Falar item' : '🎙 Falar';
}

function temReconhecimentoDeVoz() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// Coloca o texto ditado/transcrito no campo, acrescentando ao que já
// existe. Campo de lista: cada trecho vira um novo item (uma linha).
function inserirTextoFalado(campo, texto) {
  const limpo = String(texto || '').trim();
  if (!limpo) return;
  if (ehCampoDeLista(campo)) {
    const itens = limpo.split(/[,;]+/).map((t) => t.trim()).filter(Boolean);
    let valor = campo.value;
    for (const item of itens) {
      if (valor && !/\n$/.test(valor)) valor += '\n';
      valor += item;
    }
    campo.value = valor;
  } else {
    const separador = campo.value && !/\s$/.test(campo.value) ? ' ' : '';
    campo.value += separador + limpo;
  }
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  // Avisa o bloco de habilidades/recursos (extracao.js) que texto falado
  // caiu na caixa: é o gatilho da organização automática, sem botão.
  if (typeof CustomEvent !== 'undefined') {
    campo.dispatchEvent(new CustomEvent('pp-texto-falado', { bubbles: true }));
  }
  campo.focus();
}

// O ditado do navegador não funciona aqui: o botão passa a gravar a voz
// para o servidor transcrever.
function mudarParaModoGravacao(campo, botao) {
  if (!botao) return;
  botao.dataset.modo = 'gravacao';
  botao.textContent = rotuloBotaoGravar(campo);
  botao.classList.remove('ouvindo');
  botao.disabled = false;
  botao.title = 'Falar para transcrever (o ditado deste navegador não funciona aqui)';
}

// Todos os botões de voz da tela (campos comuns e caixa do bloco único),
// para a detecção do Brave e a falha observada atualizarem todos de uma
// vez — não só o botão que foi clicado.
const botoesVoz = [];

function aplicarEstadoBotaoVoz(registro) {
  const { botao, campo, tituloFalar, tituloGravar } = registro;
  if (botao.classList && botao.classList.contains && botao.classList.contains('ouvindo')) return;
  const disponivel = ditadoDisponivel();
  if (disponivel === null) {
    // Detecção do Brave ainda resolvendo: neutro e desabilitado por um
    // instante, em vez de piscar de "Falar" para "Gravar".
    botao.disabled = true;
    botao.textContent = '🎙 Preparando…';
    botao.title = 'Verificando o suporte a voz neste navegador…';
  } else if (disponivel === false) {
    mudarParaModoGravacao(campo, botao);
    if (tituloGravar) botao.title = tituloGravar;
  } else {
    delete botao.dataset.modo;
    botao.disabled = false;
    botao.textContent = rotuloBotaoFalar(campo);
    botao.title = tituloFalar || 'Ditar o texto por voz';
  }
}

// Cria o estado inicial do botão de voz de um campo já sabendo se o
// navegador suporta ditado (Brave/registro local nascem "🎙 Gravar").
// Usado pelos campos comuns (abaixo) e pela caixa do bloco único
// (extracao.js) — uma lógica só.
function configurarBotaoVoz(botao, campo, opcoes) {
  const registro = {
    botao,
    campo,
    tituloFalar: opcoes && opcoes.tituloFalar,
    tituloGravar: opcoes && opcoes.tituloGravar,
  };
  if (!botoesVoz.some((r) => r.botao === botao)) botoesVoz.push(registro);
  aplicarEstadoBotaoVoz(registro);
  return botao;
}

// A detecção do Brave resolveu: botões de voz e "Ouvir" assumem o
// estado definitivo de uma vez.
function aoResolverDeteccao() {
  botoesVoz.forEach(aplicarEstadoBotaoVoz);
  recalcularOuvir();
}


// Em endereço sem HTTPS (ex.: teste pelo IP local no celular), o navegador
// bloqueia o microfone por segurança — não é permissão negada pela pessoa.
// Na plataforma publicada com HTTPS, a voz funciona normalmente.
function microfoneBloqueadoSemHttps() {
  return typeof window !== 'undefined' && window.isSecureContext === false;
}
const AVISO_MIC_SEM_HTTPS = 'Neste endereço de teste (sem HTTPS), o navegador bloqueia o microfone por segurança — não é nada que você fez. Na plataforma publicada, a voz vai funcionar. Por enquanto, você pode digitar ou usar o microfone do teclado do celular dentro do campo de texto.';

function ouvirPara(campo, botao) {
  if (microfoneBloqueadoSemHttps()) { alert(AVISO_MIC_SEM_HTTPS); return; }
  if (botao && botao.dataset.modo === 'gravacao') { gravarPara(campo, botao); return; }
  const disponivel = ditadoDisponivel();
  if (disponivel === null) return; // detecção resolvendo; botão desabilitado
  if (disponivel === false) {
    // Brave, registro local de falha ou sem reconhecimento: direto para
    // a gravação, sem mensagem de não-suporte no caminho.
    mudarParaModoGravacao(campo, botao);
    gravarPara(campo, botao);
    return;
  }
  const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (reconhecimentoAtivo) { reconhecimentoAtivo.stop(); return; }

  const rec = new Reconhecimento();
  rec.lang = 'pt-BR';
  rec.interimResults = false;
  rec.continuous = false;
  reconhecimentoAtivo = rec;
  if (botao) { botao.textContent = '⏹ Parar de ouvir'; botao.classList.add('ouvindo'); }

  const encerrar = () => {
    if (reconhecimentoAtivo === rec) reconhecimentoAtivo = null;
    if (botao) {
      botao.textContent = botao.dataset.modo === 'gravacao' ? rotuloBotaoGravar(campo) : rotuloBotaoFalar(campo);
      botao.classList.remove('ouvindo');
    }
  };
  rec.onresult = (evento) => {
    let texto = '';
    for (let i = evento.resultIndex; i < evento.results.length; i++) {
      if (evento.results[i].isFinal) texto += evento.results[i][0].transcript + ' ';
    }
    inserirTextoFalado(campo, texto);
  };
  rec.onerror = (evento) => {
    if (evento.error === 'not-allowed') {
      encerrar();
      alert(microfoneBloqueadoSemHttps() ? AVISO_MIC_SEM_HTTPS : 'Permissão de microfone negada. Libere o microfone no navegador para ditar por voz.');
      return;
    } else if (evento.error === 'network' || evento.error === 'service-not-allowed') {
      // Ditado do navegador indisponível neste navegador (ex.: Brave):
      // registra a falha para as próximas visitas já nascerem no modo
      // gravação, troca TODOS os botões de voz da tela e oferece a
      // gravação + transcrição no servidor.
      gravarRegistroLocal(CHAVE_DITADO_FALHOU);
      botoesVoz.forEach(aplicarEstadoBotaoVoz);
      mudarParaModoGravacao(campo, botao);
      alert('O ditado direto não funciona neste navegador. Use o botão "Gravar" que apareceu: você grava a voz e a gente transcreve para você. Digitar também continua valendo.');
      if (reconhecimentoAtivo === rec) reconhecimentoAtivo = null;
      return; // o botão já ficou como "Gravar"; não volta para "Falar"
    } else if (evento.error !== 'aborted') {
      alert('Não consegui ouvir (' + evento.error + '). Tente de novo ou digite.');
    }
    encerrar();
  };
  rec.onend = encerrar;
  try { rec.start(); } catch (e) { encerrar(); }
}

// Modo gravação: grava a voz com o MediaRecorder e pede a transcrição
// ao servidor (POST /api/transcrever). O texto transcrito entra no campo
// do mesmo jeito que o ditado. Limites iguais aos da mensagem de voz do
// chat: até 3 minutos e 10 MB.
const LIMITE_GRAVACAO_SEG = 180;

function formatarTempoGravacao(segundos) {
  const m = Math.floor(segundos / 60);
  const s = String(segundos % 60).padStart(2, '0');
  return m + ':' + s;
}

async function gravarPara(campo, botao) {
  if (microfoneBloqueadoSemHttps()) { alert(AVISO_MIC_SEM_HTTPS); return; }
  if (gravacaoAtiva) {
    if (gravacaoAtiva.botao === botao && gravacaoAtiva.gravador.state === 'recording') {
      gravacaoAtiva.gravador.stop();
    }
    return;
  }
  if (typeof navigator === 'undefined' || !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
    alert('Este navegador não permite gravar a voz. Você pode digitar o texto normalmente.');
    return;
  }
  let fluxo;
  try {
    fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    alert('Permissão de microfone negada. Libere o microfone no navegador para gravar a sua voz.');
    return;
  }

  const pedacos = [];
  const gravador = new MediaRecorder(fluxo);
  const inicio = Date.now();
  gravacaoAtiva = { gravador, botao, campo };
  if (botao) { botao.classList.add('ouvindo'); }

  const temporizador = setInterval(() => {
    const segundos = Math.floor((Date.now() - inicio) / 1000);
    if (botao) botao.textContent = '⏹ Parar e transcrever (' + formatarTempoGravacao(segundos) + ')';
    if (segundos >= LIMITE_GRAVACAO_SEG && gravador.state === 'recording') gravador.stop();
  }, 500);
  if (botao) botao.textContent = '⏹ Parar e transcrever (0:00)';

  gravador.ondataavailable = (ev) => { if (ev.data && ev.data.size) pedacos.push(ev.data); };
  gravador.onstop = async () => {
    clearInterval(temporizador);
    fluxo.getTracks().forEach((t) => t.stop());
    gravacaoAtiva = null;
    if (botao) botao.classList.remove('ouvindo');
    const tipoMime = (gravador.mimeType || 'audio/webm').split(';')[0];
    const audio = new Blob(pedacos, { type: tipoMime });
    const restaurarBotao = () => {
      if (botao) { botao.disabled = false; botao.textContent = rotuloBotaoGravar(campo); }
    };
    if (!audio.size) {
      restaurarBotao();
      alert('Não gravei nenhum som. Tente de novo ou digite o texto.');
      return;
    }
    if (audio.size > 10 * 1024 * 1024) {
      restaurarBotao();
      alert('A gravação ficou muito grande para transcrever (limite de 10 MB e 3 minutos). Grave um trecho mais curto ou digite o texto.');
      return;
    }
    if (botao) { botao.disabled = true; botao.textContent = 'Transcrevendo…'; }
    try {
      const dados = new FormData();
      const extensao = tipoMime === 'audio/mp4' ? 'm4a' : (tipoMime === 'audio/ogg' ? 'ogg' : 'webm');
      dados.append('audio', audio, 'voz.' + extensao);
      const { texto } = await api('/transcrever', { method: 'POST', body: dados });
      inserirTextoFalado(campo, texto);
    } catch (e) {
      alert(e.message + ' Você pode tentar gravar de novo ou digitar o texto.');
    } finally {
      restaurarBotao();
    }
  };
  gravador.start();
}

// Botão "Ouvir" para textos já exibidos na tela (usa data-falar; delegação de clique).
// Sem voz em português no navegador, já nasce desabilitado e explicando.
function botaoOuvir(texto, rotulo) {
  const nome = rotulo || 'Ouvir';
  if (ouvirDisponivel === false) {
    return '<button type="button" class="secundario voz-btn" disabled title="' + escapeHtml(TITULO_OUVIR_INDISPONIVEL) +
      '" data-falar="' + escapeHtml(texto) + '" data-rotulo-ouvir="' + escapeHtml(nome) + '">🔊 Ouvir indisponível neste navegador</button>';
  }
  return '<button type="button" class="secundario voz-btn" data-falar="' + escapeHtml(texto) +
    '" data-rotulo-ouvir="' + escapeHtml(nome) + '">🔊 ' + escapeHtml(nome) + '</button>';
}

document.addEventListener('click', (e) => {
  const alvo = e.target.closest('[data-falar]');
  if (alvo) falar(alvo.getAttribute('data-falar'));
});

// Botões de microfone ao lado dos campos de texto/textarea das páginas (exceto telefone/e-mail/senha).
function ativarVozNosCampos() {
  document.querySelectorAll('textarea, input[type="text"]').forEach((campo) => {
    if (campo.dataset.voz === 'ok' || campo.disabled || campo.readOnly) return;
    // A caixa do bloco único tem o próprio botão de voz, à direita
    // (criado pelo extracao.js); não anexar outro aqui.
    if (campo.dataset.blocoItens === '1') return;
    // Campo que optou por não ter ditado (ex.: caixa do chat, que tem
    // só o botão de mensagem de voz — decisão do Fernando, 15 dez 2026).
    if (campo.dataset.semVoz === '1') return;
    if (['telefone', 'email', 'senha'].includes(campo.id)) return;
    campo.dataset.voz = 'ok';
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'secundario voz-btn';
    configurarBotaoVoz(botao, campo, {
      tituloFalar: ehCampoDeLista(campo)
        ? 'Ditar um item da lista por voz (cada ditado vira uma nova linha)'
        : 'Ditar o texto por voz',
      tituloGravar: 'Gravar a voz para transcrever',
    });
    botao.addEventListener('click', () => ouvirPara(campo, botao));
    campo.insertAdjacentElement('afterend', botao);
  });
}

detectarBrave();
verificarVozOuvir();
verificarVozServidor();

document.addEventListener('DOMContentLoaded', () => {
  ativarVozNosCampos();
  atualizarBotoesOuvir();
  // Reage a campos e botões criados depois (ex.: áreas que aparecem após o login).
  const observador = new MutationObserver(() => { ativarVozNosCampos(); atualizarBotoesOuvir(); });
  observador.observe(document.body, { childList: true, subtree: true });
});
