// Bloco único de habilidades/recursos (13 dez 2026, fusão dos dois
// blocos antigos a pedido do Fernando ao validar a release f30b130).
//
// Antes havia dois blocos redundantes: a lista "um por linha ou
// separados por vírgula" e o "conte do seu jeito" com Organizar. Agora
// é uma caixa só, com este procedimento:
//   1. a pessoa descreve por texto ou por voz (botão 🎙 à direita da
//      caixa; se for voz, o ditado/transcrição cai na caixa);
//   2. os itens são organizados automaticamente (17 dez 2026, sem botão
//      Organizar): quando texto falado cai na caixa, quando a pessoa sai
//      da caixa com texto alterado e, no limite, ao salvar — e viram
//      chips editáveis/removíveis (com CBO/categoria), para conferir;
//   3. ao salvar, a tela envia o texto original da caixa E os itens.
// Digitar item a item continua valendo: um item por linha ou separados
// por vírgulas. Edições manuais dos chips (remover/corrigir/remoto)
// nunca são desfeitas por reorganização: só se reorganiza quando o
// texto da caixa mudou desde a última organização, e a flag remoto de
// itens com o mesmo texto é preservada. Se a organização falhar (rede),
// os itens saem da separação por linha/vírgula da caixa (nada se perde
// e o salvar nunca trava).
//
// Uso nas telas:
//   const bloco = ativarBlocoItens({ campoId: 'habilidades',
//     tipo: 'habilidades', exemplo: 'Ex.: ...' });
//   bloco.definir({ texto, itens });   // ao reabrir perfil/edição
//   const { texto, itens } = await bloco.obterOrganizado();  // ao salvar
//   bloco.obter();  // síncrono, sem organizar (vigia de alterações)
// `itens` em definir() pode ser lista de textos ou de objetos
// { texto, cbo_codigo, cbo_titulo } / { texto, categoria }.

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

const blocosItens = {};

function ativarBlocoItens({ campoId, tipo, exemplo, permitirRemoto }) {
  if (blocosItens[campoId]) return blocosItens[campoId];
  const campo = document.getElementById(campoId);
  if (!campo) return null;

  // A caixa é o textarea que já existe na tela (mesmo id de sempre).
  // data-bloco-itens avisa o voz.js: ditado como texto livre e nada de
  // anexar outro botão de voz — o daqui fica à direita da caixa.
  campo.dataset.blocoItens = '1';
  campo.dataset.voz = 'ok';
  if (exemplo && !campo.placeholder) campo.placeholder = exemplo;
  if (!campo.rows || campo.rows < 3) campo.rows = 3;

  const bloco = document.createElement('div');
  bloco.className = 'bloco-itens';
  bloco.id = 'bloco-' + campoId;
  campo.insertAdjacentElement('beforebegin', bloco);

  const linha = document.createElement('div');
  linha.className = 'bloco-itens-linha';
  bloco.appendChild(linha);
  linha.appendChild(campo);

  // Botão de voz à direita da caixa. Quem decide "🎙 Falar" ou
  // "🎙 Gravar" é o voz.js (fonte única: Brave detectado ou falha já
  // observada neste navegador já nasce "Gravar", sem mensagem no caminho).
  const botaoVoz = document.createElement('button');
  botaoVoz.type = 'button';
  botaoVoz.className = 'secundario voz-btn bloco-itens-voz';
  configurarBotaoVoz(botaoVoz, campo, {
    tituloFalar: 'Ditar por voz — o texto cai na caixa',
    tituloGravar: 'Gravar a voz para transcrever — o texto cai na caixa',
  });
  botaoVoz.addEventListener('click', () => ouvirPara(campo, botaoVoz));
  linha.appendChild(botaoVoz);

  const resto = document.createElement('div');
  resto.innerHTML =
    '<div class="extracao-acoes">' +
    // data-ouvir-itens + data-rotulo-ouvir colocam este botão sob a
    // mesma detecção dos demais "Ouvir" (voz.js): no Brave ele nasce
    // desabilitado com o rótulo honesto, como nas outras telas.
    '<button type="button" class="secundario" data-acao="ouvir" data-ouvir-itens="1" ' +
    'data-rotulo-ouvir="Ouvir os itens" style="display:none">🔊 Ouvir os itens</button>' +
    '</div>' +
    '<div class="chips" aria-live="polite"></div>' +
    (permitirRemoto
      ? '<p class="muted legenda-remoto"><span class="chip-remoto-btn ativo legenda-r">R</span> = pode ser feito à distância (remoto), sem estar no bairro. Toque no R do item para ligar ou desligar.</p>'
      : '') +
    '<p class="muted extracao-aviso" aria-live="polite"></p>';
  bloco.appendChild(resto);
  if (typeof atualizarBotoesOuvir === 'function') atualizarBotoesOuvir();

  const areaChips = resto.querySelector('.chips');
  const aviso = resto.querySelector('.extracao-aviso');
  const botaoOuvirItens = resto.querySelector('[data-acao="ouvir"]');

  let itens = [];          // chips atuais: [{ texto, cbo_codigo, cbo_titulo, categoria }]
  let textoOrganizado = null; // texto da caixa quando os chips foram gerados/carregados

  function rotuloItem(item) {
    if (tipo === 'habilidades') {
      return item.cbo_codigo ? 'CBO ' + item.cbo_codigo + ' · ' + (item.cbo_titulo || '') : '';
    }
    return ROTULOS_CATEGORIA_UI[item.categoria] || '';
  }

  function renderizarChips() {
    areaChips.innerHTML = itens.map((item, i) => {
      const rotulo = rotuloItem(item);
      return '<span class="chip' + (item.remoto ? ' chip-remoto' : '') + '">' +
        '<button type="button" class="chip-texto" data-editar="' + i + '" title="Toque para corrigir">' +
        escapeHtml(item.texto) + (rotulo ? ' <span class="chip-rotulo">' + escapeHtml(rotulo) + '</span>' : '') +
        (item.remoto ? ' <span class="chip-rotulo">· remoto</span>' : '') +
        '</button>' +
        // Match remoto (16 dez 2026): só nos blocos de projeto, o dono
        // marca item a item o que pode ser feito à distância.
        (permitirRemoto
          ? '<button type="button" class="chip-remoto-btn' + (item.remoto ? ' ativo' : '') +
            '" data-remoto="' + i + '" aria-pressed="' + (item.remoto ? 'true' : 'false') +
            '" title="Remoto: pode ser feito à distância, sem estar no bairro" aria-label="Marcar como remoto">R</button>'
          : '') +
        '<button type="button" class="chip-remover" data-remover="' + i + '" aria-label="Remover ' + escapeHtml(item.texto) + '">×</button>' +
        '</span>';
    }).join('');
    botaoOuvirItens.style.display = itens.length ? '' : 'none';
    // Avisa a tela (ex.: vigia do "Salvar alterações") que os itens
    // mudaram — Organizar é assíncrono e não gera evento de formulário.
    campo.dispatchEvent(new CustomEvent('pp-alterado', { bubbles: true }));
    areaChips.querySelectorAll('[data-remover]').forEach((b) => {
      b.addEventListener('click', () => {
        itens.splice(Number(b.dataset.remover), 1);
        renderizarChips();
      });
    });
    areaChips.querySelectorAll('[data-remoto]').forEach((b) => {
      b.addEventListener('click', () => {
        const i = Number(b.dataset.remoto);
        itens[i] = { ...itens[i], remoto: !itens[i].remoto };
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

  // Organização automática (17 dez 2026): sem botão Organizar. Roda
  // quando texto falado cai na caixa, quando a pessoa sai da caixa com
  // texto alterado e ao salvar (obterOrganizado). Só reorganiza se o
  // texto mudou desde a última organização — edições manuais dos chips
  // (remover/corrigir/remoto) nunca são desfeitas por cima.
  let organizando = null; // promessa da organização em curso, se houver

  async function organizarSeMudou() {
    const texto = campo.value.trim();
    if (!texto || texto === textoOrganizado) return;
    if (organizando) { await organizando; return organizarSeMudou(); }
    aviso.textContent = 'Organizando…';
    organizando = (async () => {
      try {
        const { itens: propostos, fonte } = await api('/extrair', {
          method: 'POST',
          body: JSON.stringify({ texto, tipo }),
        });
        // Preserva a flag remoto de itens que já existiam com o mesmo texto.
        const remotosAntes = new Set(itens.filter((i) => i.remoto).map((i) => i.texto));
        itens = (propostos || []).map((item) =>
          remotosAntes.has(item.texto) ? { ...item, remoto: true } : item);
        textoOrganizado = texto;
        renderizarChips();
        aviso.textContent = itens.length
          ? 'Confira os itens abaixo — toque num item para corrigir, ou no × para remover. ' +
            (fonte === 'ia' ? 'Organizado com ajuda de IA.' : 'Organizado automaticamente.')
          : 'Não encontrei itens nesse texto. Tente contar de outro jeito, ou digite um item por linha.';
      } catch (e) {
        // Falha de rede/IA não trava nada: os chips antigos ficam e, ao
        // salvar, valem os itens da separação linha/vírgula da caixa.
        aviso.textContent = 'Não consegui organizar agora — ao salvar, os itens saem do texto da caixa. ' + e.message;
      } finally {
        organizando = null;
      }
    })();
    await organizando;
  }

  // Se a pessoa mexer na caixa depois de organizar, avisa que os itens
  // serão atualizados sozinhos (ao sair da caixa ou ao salvar).
  campo.addEventListener('input', () => {
    if (itens.length && textoOrganizado !== null && campo.value.trim() !== textoOrganizado) {
      aviso.textContent = 'Você alterou o texto — os itens serão atualizados ao sair da caixa ou ao salvar.';
    }
  });
  // Saiu da caixa com texto alterado: organiza.
  campo.addEventListener('change', () => { organizarSeMudou(); });
  // Texto falado caiu na caixa (voz.js): organiza na hora.
  campo.addEventListener('pp-texto-falado', () => { organizarSeMudou(); });

  botaoOuvirItens.addEventListener('click', () => {
    if (!itens.length) return;
    falar('Itens encontrados: ' + itens.map((i) => i.texto).join(', ') + '.');
  });

  const apiBloco = {
    // Ao reabrir perfil/edição: caixa com o texto original salvo (ou os
    // itens juntos, em dados antigos sem texto) e chips atuais.
    definir({ texto, itens: itensSalvos } = {}) {
      itens = (itensSalvos || []).map((item) =>
        typeof item === 'string' ? { texto: item } : { ...item, texto: item.texto || item.texto_original || '' }
      ).filter((item) => item.texto);
      campo.value = (texto && String(texto).trim())
        ? String(texto)
        : itens.map((i) => i.texto).join(', ');
      textoOrganizado = campo.value.trim();
      aviso.textContent = '';
      renderizarChips();
    },
    // Ao salvar: texto original da caixa + itens. Chips valem quando
    // foram organizados/carregados e a caixa não mudou depois; senão os
    // itens saem da separação por linha/vírgula da caixa.
    obter() {
      const texto = campo.value.trim();
      const chipsValem = itens.length > 0 && textoOrganizado !== null && texto === textoOrganizado;
      return {
        texto,
        // Com remoto permitido, os itens vão como objetos { texto, remoto }.
        itens: chipsValem
          ? (permitirRemoto
              ? itens.map((i) => ({ texto: i.texto, remoto: !!i.remoto }))
              : itens.map((i) => i.texto))
          : campoParaLista(texto),
      };
    },
    // Ao salvar: organiza primeiro se o texto mudou (esperando a IA) e
    // devolve o mesmo formato de obter(). Nunca rejeita: se a
    // organização falhar, obter() cai na separação linha/vírgula.
    async obterOrganizado() {
      try { await organizarSeMudou(); } catch (e) { /* obter() resolve */ }
      return apiBloco.obter();
    },
  };
  blocosItens[campoId] = apiBloco;
  return apiBloco;
}
