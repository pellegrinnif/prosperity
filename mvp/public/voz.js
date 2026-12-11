// Voz e escuta da Plataforma Prosperidade — Web Speech API do navegador (custo zero).
// Falar: speechSynthesis em pt-BR. Ouvir: SpeechRecognition/webkitSpeechRecognition em pt-BR
// (requer Chrome/Edge e permissão de microfone; em outros navegadores o botão avisa e a digitação continua valendo).

let reconhecimentoAtivo = null;

function vozPtBR() {
  if (!('speechSynthesis' in window)) return null;
  const vozes = window.speechSynthesis.getVoices();
  return vozes.find((v) => v.lang && v.lang.toLowerCase().startsWith('pt-br'))
      || vozes.find((v) => v.lang && v.lang.toLowerCase().startsWith('pt'))
      || null;
}

function falar(texto) {
  const limpo = String(texto || '').trim();
  if (!limpo) return;
  if (!('speechSynthesis' in window)) { alert('Este navegador não tem leitura em voz.'); return; }
  window.speechSynthesis.cancel();
  const fala = new SpeechSynthesisUtterance(limpo);
  fala.lang = 'pt-BR';
  fala.rate = 1;
  const voz = vozPtBR();
  if (voz) fala.voice = voz;
  window.speechSynthesis.speak(fala);
}

function pararFala() {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

// Campos de lista (um item por linha ou separado por vírgula): o ditado
// acrescenta um NOVO item, nunca cola o texto no meio do item anterior.
// A lista é explícita (data-lista="1" no HTML) com os ids conhecidos como
// reserva — assim cobre cadastro, perfil e novo projeto.
const CAMPOS_LISTA = new Set([
  'habilidades', 'competencias', 'recursos',
  'habilidades_necessarias', 'recursos_necessarios',
]);

function ehCampoDeLista(campo) {
  return campo.dataset.lista === '1' || CAMPOS_LISTA.has(campo.id);
}

function rotuloBotaoFalar(campo) {
  return ehCampoDeLista(campo) ? '🎙 Falar item' : '🎙 Falar';
}

function ouvirPara(campo, botao) {
  const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Reconhecimento) {
    alert('Este navegador não aceita ditado por voz. Você pode digitar normalmente.');
    return;
  }
  if (reconhecimentoAtivo) { reconhecimentoAtivo.stop(); return; }

  const rec = new Reconhecimento();
  rec.lang = 'pt-BR';
  rec.interimResults = false;
  rec.continuous = false;
  reconhecimentoAtivo = rec;
  if (botao) { botao.textContent = '⏹ Parar de ouvir'; botao.classList.add('ouvindo'); }

  const encerrar = () => {
    if (reconhecimentoAtivo === rec) reconhecimentoAtivo = null;
    if (botao) { botao.textContent = rotuloBotaoFalar(campo); botao.classList.remove('ouvindo'); }
  };
  rec.onresult = (evento) => {
    let texto = '';
    for (let i = evento.resultIndex; i < evento.results.length; i++) {
      if (evento.results[i].isFinal) texto += evento.results[i][0].transcript + ' ';
    }
    texto = texto.trim();
    if (texto) {
      if (ehCampoDeLista(campo)) {
        // Campo de lista: cada trecho ditado vira um novo item (uma linha).
        // "pedreiro, pintor" ditado vira duas linhas, não "pedreiro, pintor"
        // colado no item anterior.
        const itens = texto.split(/[,;]+/).map((t) => t.trim()).filter(Boolean);
        let valor = campo.value;
        for (const item of itens) {
          if (valor && !/\n$/.test(valor)) valor += '\n';
          valor += item;
        }
        campo.value = valor;
      } else {
        const separador = campo.value && !/\s$/.test(campo.value) ? ' ' : '';
        campo.value += separador + texto;
      }
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      campo.focus();
    }
  };
  rec.onerror = (evento) => {
    if (evento.error === 'not-allowed') alert('Permissão de microfone negada. Libere o microfone no navegador para ditar por voz.');
    else if (evento.error !== 'aborted') alert('Não consegui ouvir (' + evento.error + '). Tente de novo ou digite.');
    encerrar();
  };
  rec.onend = encerrar;
  try { rec.start(); } catch (e) { encerrar(); }
}

// Botão "Ouvir" para textos já exibidos na tela (usa data-falar; delegação de clique).
function botaoOuvir(texto, rotulo) {
  return '<button type="button" class="secundario voz-btn" data-falar="' + escapeHtml(texto) + '">🔊 ' + escapeHtml(rotulo || 'Ouvir') + '</button>';
}

document.addEventListener('click', (e) => {
  const alvo = e.target.closest('[data-falar]');
  if (alvo) falar(alvo.getAttribute('data-falar'));
});

// Botões de microfone ao lado dos campos de texto/textarea das páginas (exceto telefone/e-mail/senha).
function ativarVozNosCampos() {
  document.querySelectorAll('textarea, input[type="text"]').forEach((campo) => {
    if (campo.dataset.voz === 'ok' || campo.disabled || campo.readOnly) return;
    if (['telefone', 'email', 'senha'].includes(campo.id)) return;
    campo.dataset.voz = 'ok';
    const botao = document.createElement('button');
    botao.type = 'button';
    botao.className = 'secundario voz-btn';
    botao.textContent = rotuloBotaoFalar(campo);
    botao.title = ehCampoDeLista(campo)
      ? 'Ditar um item da lista por voz (cada ditado vira uma nova linha)'
      : 'Ditar o texto por voz';
    botao.addEventListener('click', () => ouvirPara(campo, botao));
    campo.insertAdjacentElement('afterend', botao);
  });
}

if ('speechSynthesis' in window) window.speechSynthesis.getVoices();

document.addEventListener('DOMContentLoaded', () => {
  ativarVozNosCampos();
  // Reage a campos criados depois (ex.: áreas que aparecem após o login).
  const observador = new MutationObserver(() => ativarVozNosCampos());
  observador.observe(document.body, { childList: true, subtree: true });
});
