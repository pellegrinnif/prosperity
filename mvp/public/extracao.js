// Extração de itens de texto livre/ditado com confirmação em chips
// (12 dez 2026). A pessoa escreve ou dita do jeito dela, toca em
// "Organizar", confere os itens propostos (pode corrigir e remover) e
// confirma: os itens entram na lista um-por-linha de sempre. Quem
// preferir digitar item a item na lista continua podendo — nada muda.
//
// Uso: ativarExtracao({ campoListaId: 'habilidades', tipo: 'habilidades' })
// O botão de voz no campo livre vem do voz.js (🎙 Falar), como nos
// outros campos de texto.

const ROTULOS_CATEGORIA_UI = {
  materiais: 'Materiais',
  ferramentas_equipamentos: 'Ferramentas e equipamentos',
  espaco: 'Espaço',
  transporte: 'Transporte',
  financeiro: 'Financeiro',
  humano_tempo: 'Pessoas e tempo',
  juridico_legal: 'Jurídico e legal',
  divulgacao_comunicacao: 'Divulgação e comunicação',
  outros: 'Outros',
};

function ativarExtracao({ campoListaId, tipo, exemplo }) {
  const campoLista = document.getElementById(campoListaId);
  if (!campoLista || document.getElementById('extracao-' + campoListaId)) return;

  const bloco = document.createElement('div');
  bloco.className = 'extracao';
  bloco.id = 'extracao-' + campoListaId;
  const idLivre = 'livre-' + campoListaId;
  bloco.innerHTML =
    '<label for="' + idLivre + '">Ou conte do seu jeito, falando ou escrevendo — a gente organiza para você</label>' +
    '<textarea id="' + idLivre + '" rows="3" placeholder="' + escapeHtml(exemplo || '') + '"></textarea>' +
    '<div class="extracao-acoes">' +
    '<button type="button" class="secundario" data-acao="organizar">✨ Organizar</button>' +
    '</div>' +
    '<div class="chips" aria-live="polite"></div>' +
    '<p class="muted extracao-aviso" aria-live="polite"></p>' +
    '<div class="extracao-acoes" data-confirmar style="display:none">' +
    '<button type="button" data-acao="confirmar">Confirmar e colocar na lista</button> ' +
    '<button type="button" class="secundario" data-acao="ouvir">🔊 Ouvir os itens</button>' +
    '</div>';
  // Insere depois do botão de voz do campo de lista, se ele já existir.
  const botaoVoz = campoLista.nextElementSibling;
  if (botaoVoz && botaoVoz.classList && botaoVoz.classList.contains('voz-btn')) {
    botaoVoz.insertAdjacentElement('afterend', bloco);
  } else {
    campoLista.insertAdjacentElement('afterend', bloco);
  }

  const campoLivre = bloco.querySelector('#' + CSS.escape(idLivre));
  const areaChips = bloco.querySelector('.chips');
  const aviso = bloco.querySelector('.extracao-aviso');
  const areaConfirmar = bloco.querySelector('[data-confirmar]');
  let itens = [];

  function rotuloItem(item) {
    if (tipo === 'habilidades') {
      return item.cbo_codigo ? 'CBO ' + item.cbo_codigo + ' · ' + (item.cbo_titulo || '') : '';
    }
    return ROTULOS_CATEGORIA_UI[item.categoria] || '';
  }

  function renderizarChips() {
    areaChips.innerHTML = itens.map((item, i) => {
      const rotulo = rotuloItem(item);
      return '<span class="chip">' +
        '<button type="button" class="chip-texto" data-editar="' + i + '" title="Toque para corrigir">' +
        escapeHtml(item.texto) + (rotulo ? ' <span class="chip-rotulo">' + escapeHtml(rotulo) + '</span>' : '') +
        '</button>' +
        '<button type="button" class="chip-remover" data-remover="' + i + '" aria-label="Remover ' + escapeHtml(item.texto) + '">×</button>' +
        '</span>';
    }).join('');
    areaConfirmar.style.display = itens.length ? 'block' : 'none';
    areaChips.querySelectorAll('[data-remover]').forEach((b) => {
      b.addEventListener('click', () => {
        itens.splice(Number(b.dataset.remover), 1);
        renderizarChips();
      });
    });
    areaChips.querySelectorAll('[data-editar]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.editar);
        const novo = prompt('Corrigir o item:', itens[i].texto);
        if (novo === null) return;
        const texto = novo.trim();
        if (!texto) { itens.splice(i, 1); } else { itens[i] = { ...itens[i], texto }; }
        renderizarChips();
      });
    });
  }

  bloco.querySelector('[data-acao="organizar"]').addEventListener('click', async () => {
    const texto = campoLivre.value.trim();
    aviso.textContent = '';
    if (!texto) {
      aviso.textContent = 'Escreva ou dite um texto primeiro — do seu jeito, sem se preocupar com vírgulas.';
      campoLivre.focus();
      return;
    }
    aviso.textContent = 'Organizando…';
    try {
      const { itens: propostos, fonte } = await api('/extrair', {
        method: 'POST',
        body: JSON.stringify({ texto, tipo }),
      });
      itens = propostos || [];
      renderizarChips();
      aviso.textContent = itens.length
        ? 'Confira os itens abaixo — toque num item para corrigir, ou no × para remover. ' +
          (fonte === 'ia' ? 'Organizado com ajuda de IA.' : 'Organizado automaticamente.')
        : 'Não encontrei itens nesse texto. Tente contar de outro jeito, ou digite um item por linha na lista acima.';
    } catch (e) {
      aviso.textContent = e.message;
    }
  });

  bloco.querySelector('[data-acao="confirmar"]').addEventListener('click', () => {
    if (!itens.length) return;
    const existentes = campoParaLista(campoLista.value);
    const vistos = new Set(existentes.map((t) => t.toLowerCase()));
    for (const item of itens) {
      if (!vistos.has(item.texto.toLowerCase())) {
        existentes.push(item.texto);
        vistos.add(item.texto.toLowerCase());
      }
    }
    campoLista.value = existentes.join('\n');
    campoLista.dispatchEvent(new Event('input', { bubbles: true }));
    itens = [];
    campoLivre.value = '';
    renderizarChips();
    aviso.textContent = 'Itens colocados na lista acima. Confira e salve quando estiver pronto.';
    campoLista.focus();
  });

  bloco.querySelector('[data-acao="ouvir"]').addEventListener('click', () => {
    if (!itens.length) return;
    falar('Itens encontrados: ' + itens.map((i) => i.texto).join(', ') + '.');
  });
}
