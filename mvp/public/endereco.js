// Campo de endereço com autocomplete e mapa (13 dez 2026).
//
// Pedido do Fernando: na inclusão do endereço (cadastro, perfil, novo
// projeto e edição), digitar e ver a lista de locais correspondentes,
// mostrar o escolhido no mapa, começar pela localização da pessoa ou
// pelo mapa do país, e poder escolher direto no mapa.
//
// Como funciona:
//   - digitar (3+ letras) busca em /api/endereco/buscar (o servidor faz
//     a ponte com o OpenStreetMap/Nominatim: identificação, cache e
//     limite de 1 req/s — ver src/utils/endereco.js);
//   - escolher da lista preenche endereço, bairro, cidade, UF e o pino;
//   - o mapa é Leaflet vendorado (public/vendor/leaflet, sem CDN); os
//     tiles vêm do OpenStreetMap e precisam de internet no navegador;
//   - pino arrastável e toque/clique no mapa reposicionam o ponto e
//     buscam o endereço reverso;
//   - se a busca falhar ou não achar, nada trava: a pessoa digita o
//     endereço livre e/ou marca o ponto no mapa manualmente;
//   - sem mapa (Leaflet não carregou), digitar e escolher da lista basta.
//
// Uso nas telas:
//   const campoEndereco = ativarCampoEndereco({ containerId: 'endereco',
//     rotulo: 'Seu endereço (bairro, cidade)', ajuda: '...' });
//   campoEndereco.definir({ endereco_texto, bairro, cidade, uf,
//     latitude, longitude, localizacao_texto });  // ao reabrir
//   const dados = campoEndereco.obter();          // ao salvar
// obter() devolve { localizacao_texto, endereco_texto, bairro, cidade,
// uf, latitude, longitude } — localizacao_texto é o resumo público
// ("Bairro, Cidade/UF"); o endereço exato vai à parte e nunca é público.

const camposEndereco = {};
const cacheBuscaEndereco = new Map(); // consulta -> resultados (sessão)

function ativarCampoEndereco({ containerId, rotulo, ajuda }) {
  if (camposEndereco[containerId]) return camposEndereco[containerId];
  const container = document.getElementById(containerId);
  if (!container) return null;

  const estado = {
    endereco_texto: null, bairro: null, cidade: null, uf: null,
    latitude: null, longitude: null, escolhido: false,
    // definido: já veio endereço salvo (definir) ou a pessoa mexeu no
    // campo. Nesse caso a localização AUTOMÁTICA nunca sobrescreve o
    // que está na tela (bug de 15 dez 2026: o projeto salvo na Região
    // da Represa reabria com o endereço da casa, porque a geolocalização
    // concedida respondia DEPOIS do definir() e movia pino e texto).
    definido: false,
  };

  container.classList.add('campo-endereco');
  container.innerHTML =
    '<label for="' + containerId + '-busca">' + escapeHtml(rotulo || 'Endereço') + '</label>' +
    (ajuda ? '<p class="ajuda">' + escapeHtml(ajuda) + '</p>' : '') +
    '<p class="ajuda">Usamos para encontrar projetos perto de você; seu endereço exato não aparece para ninguém.</p>' +
    '<div class="endereco-busca">' +
    '<input id="' + containerId + '-busca" type="text" autocomplete="off" ' +
    'placeholder="Digite rua e número, bairro ou cidade…" role="combobox" ' +
    'aria-expanded="false" aria-controls="' + containerId + '-resultados" ' +
    'aria-autocomplete="list">' +
    '<ul id="' + containerId + '-resultados" class="endereco-resultados" ' +
    'role="listbox" style="display:none"></ul>' +
    '</div>' +
    '<p class="ajuda endereco-status" aria-live="polite"></p>' +
    '<div id="' + containerId + '-mapa" class="endereco-mapa" ' +
    'aria-label="Mapa para marcar o ponto do endereço"></div>' +
    '<div class="endereco-acoes">' +
    '<button type="button" class="secundario endereco-localizar">📍 Usar minha localização</button>' +
    '</div>' +
    '<p class="ajuda">Toque no mapa ou arraste o pino para ajustar o ponto. ' +
    'Sem mapa, basta digitar e escolher um resultado da lista.</p>';

  const input = container.querySelector('input');
  const lista = container.querySelector('.endereco-resultados');
  const status = container.querySelector('.endereco-status');
  const mapaEl = container.querySelector('.endereco-mapa');
  const btnLocalizar = container.querySelector('.endereco-localizar');

  let mapa = null;
  let pino = null;
  let resultados = [];
  let ativo = -1;
  let sequenciaBusca = 0;
  let temporizador = null;
  const movimentoReduzido = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function dizer(texto) { status.textContent = texto || ''; }

  function resumo() {
    const partes = [];
    if (estado.bairro && estado.bairro !== estado.cidade) partes.push(estado.bairro);
    if (estado.cidade) partes.push(estado.uf ? estado.cidade + '/' + estado.uf : estado.cidade);
    else if (estado.uf) partes.push(estado.uf);
    return partes.length ? partes.join(', ') : null;
  }

  function atualizarStatus() {
    const r = resumo();
    if (estado.escolhido && r) dizer('📍 ' + r + ' — confira o pino no mapa.');
    else if (estado.latitude !== null) dizer('📍 Ponto marcado no mapa.');
    else dizer('');
  }

  // ---- Mapa (Leaflet vendorado; tiles do OpenStreetMap) ----
  function garantirMapa() {
    if (mapa || typeof L === 'undefined') {
      if (typeof L === 'undefined') mapaEl.style.display = 'none';
      return mapa;
    }
    L.Icon.Default.imagePath = '/vendor/leaflet/images/';
    mapa = L.map(mapaEl, { scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    }).addTo(mapa);
    // Começa pelo mapa do Brasil; definir()/localização reposicionam.
    mapa.setView([-14.235, -51.925], 4);
    mapa.on('click', (e) => posicionarPino(e.latlng.lat, e.latlng.lng, true));
    // Formulário dentro de área escondida (edição do projeto): quando o
    // mapa aparece, o Leaflet precisa recalcular o tamanho.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entradas) => {
        if (entradas.some((e) => e.isIntersecting) && mapa) mapa.invalidateSize();
      }).observe(mapaEl);
    }
    return mapa;
  }

  function mostrarPino(lat, lng, zoom) {
    if (!garantirMapa()) return;
    if (!pino) {
      pino = L.marker([lat, lng], { draggable: true }).addTo(mapa);
      pino.on('dragend', () => {
        const pos = pino.getLatLng();
        posicionarPino(pos.lat, pos.lng, true);
      });
    } else {
      pino.setLatLng([lat, lng]);
    }
    mapa.setView([lat, lng], zoom || Math.max(mapa.getZoom(), 15),
      { animate: !movimentoReduzido });
  }

  // Move o ponto (clique, arrastar, localização): grava as coordenadas na
  // hora e busca o endereço reverso sem travar a tela.
  let sequenciaReverso = 0;
  async function posicionarPino(lat, lng, buscarReverso) {
    estado.latitude = Number(lat);
    estado.longitude = Number(lng);
    mostrarPino(estado.latitude, estado.longitude);
    atualizarStatus();
    avisarAlteracao();
    if (!buscarReverso) return;
    const minha = ++sequenciaReverso;
    try {
      const { resultado } = await api(
        '/endereco/reverso?lat=' + estado.latitude + '&lng=' + estado.longitude);
      if (minha !== sequenciaReverso || !resultado) return;
      aplicarResultado(resultado, false, true);
    } catch (e) {
      // Sem endereço reverso, o ponto continua válido: a pessoa pode
      // digitar o endereço livre por cima.
      if (minha === sequenciaReverso) {
        dizer('📍 Ponto marcado no mapa. Se quiser, digite o endereço acima.');
      }
    }
  }

  function avisarAlteracao() {
    container.dispatchEvent(new CustomEvent('pp-alterado', { bubbles: true }));
  }

  // preservarCoordenadas: no reverso (pino movido), as coordenadas são
  // as do ponto que a pessoa marcou — o resultado só traz o texto do
  // endereço mais próximo, sem deslocar o pino para o centroide dele.
  function aplicarResultado(r, moverMapa, preservarCoordenadas) {
    estado.endereco_texto = r.endereco || null;
    estado.bairro = r.bairro || null;
    estado.cidade = r.cidade || null;
    estado.uf = r.uf || null;
    if (!preservarCoordenadas) {
      estado.latitude = r.latitude;
      estado.longitude = r.longitude;
    }
    estado.escolhido = true;
    input.value = r.endereco || r.rotulo || '';
    fecharLista();
    if (moverMapa !== false) mostrarPino(r.latitude, r.longitude, 16);
    atualizarStatus();
    avisarAlteracao();
    // Número digitado que o mapa não tinha mapeado: ele já entrou no
    // endereço guardado (r.endereco), mas o pino está no logradouro.
    if (r.numero_informado) {
      const onde = resumo();
      dizer('📍 ' + (onde ? onde + ' — ' : '') + 'número ' + r.numero_informado +
        ' guardado. O pino está no logradouro: arraste para o ponto exato, se precisar.');
    }
  }

  // ---- Autocomplete ----
  function fecharLista() {
    lista.style.display = 'none';
    lista.innerHTML = '';
    resultados = [];
    ativo = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function abrirLista(itens) {
    resultados = itens;
    ativo = -1;
    if (!itens.length) {
      lista.innerHTML = '<li class="endereco-sem-resultado">Nenhum lugar encontrado. ' +
        'Confira a escrita ou marque o ponto no mapa.</li>';
    } else {
      lista.innerHTML = itens.map((r, i) =>
        '<li role="option" id="' + containerId + '-opcao-' + i + '" ' +
        'aria-selected="false" data-indice="' + i + '">' +
        escapeHtml(r.rotulo || r.endereco || '') + '</li>').join('');
      lista.querySelectorAll('li[data-indice]').forEach((li) => {
        li.addEventListener('mousedown', (e) => {
          e.preventDefault(); // não perder o foco antes de escolher
          aplicarResultado(resultados[Number(li.dataset.indice)]);
        });
      });
    }
    lista.style.display = 'block';
    input.setAttribute('aria-expanded', 'true');
  }

  function destacar(indice) {
    ativo = indice;
    lista.querySelectorAll('li[data-indice]').forEach((li, i) => {
      li.classList.toggle('ativa', i === indice);
      li.setAttribute('aria-selected', i === indice ? 'true' : 'false');
    });
    if (indice >= 0) {
      input.setAttribute('aria-activedescendant', containerId + '-opcao-' + indice);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  async function buscar(consulta) {
    const minha = ++sequenciaBusca;
    if (cacheBuscaEndereco.has(consulta)) {
      abrirLista(cacheBuscaEndereco.get(consulta));
      return;
    }
    dizer('Buscando lugares…');
    try {
      const { resultados: achados } = await api(
        '/endereco/buscar?q=' + encodeURIComponent(consulta));
      if (minha !== sequenciaBusca) return;
      cacheBuscaEndereco.set(consulta, achados || []);
      abrirLista(achados || []);
      atualizarStatus();
    } catch (e) {
      if (minha !== sequenciaBusca) return;
      fecharLista();
      dizer('Não consegui consultar o mapa agora. Você pode digitar o ' +
        'endereço e marcar o ponto no mapa manualmente.');
    }
  }

  input.addEventListener('input', () => {
    estado.definido = true; // a pessoa mexeu: nada automático sobrescreve
    // Editou à mão depois de escolher: cidade/UF estruturados podem não
    // corresponder mais ao texto — limpa para não mentir no panorama.
    // O pino fica onde está até escolher de novo ou mover no mapa.
    if (estado.escolhido) {
      estado.escolhido = false;
      estado.endereco_texto = null;
      estado.bairro = null;
      estado.cidade = null;
      estado.uf = null;
    }
    clearTimeout(temporizador);
    const consulta = input.value.trim();
    if (consulta.length < 3) { fecharLista(); atualizarStatus(); return; }
    temporizador = setTimeout(() => buscar(consulta), 600);
  });

  input.addEventListener('keydown', (e) => {
    if (lista.style.display === 'none') return;
    if (e.key === 'ArrowDown' && resultados.length) {
      e.preventDefault();
      destacar(Math.min(ativo + 1, resultados.length - 1));
    } else if (e.key === 'ArrowUp' && resultados.length) {
      e.preventDefault();
      destacar(Math.max(ativo - 1, 0));
    } else if (e.key === 'Enter' && ativo >= 0 && resultados[ativo]) {
      e.preventDefault();
      aplicarResultado(resultados[ativo]);
    } else if (e.key === 'Escape') {
      fecharLista();
    }
  });

  input.addEventListener('blur', () => setTimeout(fecharLista, 150));

  // ---- Minha localização (só com permissão; negar não bloqueia) ----
  // automatica=true só na abertura da tela: se já houver endereço salvo
  // ou qualquer interação, ela desiste em silêncio — inclusive quando a
  // resposta da geolocalização chega depois do definir() (15 dez 2026).
  function usarMinhaLocalizacao(automatica) {
    if (automatica && (estado.definido || estado.latitude !== null)) return;
    if (!navigator.geolocation) {
      if (!automatica) dizer('Este navegador não oferece localização. Digite o endereço ou toque no mapa.');
      return;
    }
    if (!automatica) dizer('Procurando sua localização…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (automatica && (estado.definido || estado.latitude !== null)) return;
        posicionarPino(pos.coords.latitude, pos.coords.longitude, true);
      },
      () => { if (!automatica) dizer('Não consegui obter sua localização. Digite o endereço ou toque no mapa — sem problema.'); },
      { timeout: 10000, maximumAge: 60000 }
    );
  }
  btnLocalizar.addEventListener('click', () => usarMinhaLocalizacao(false));

  garantirMapa();
  // Se a permissão de localização já foi concedida antes, começa pela
  // pessoa; senão, mapa do Brasil e o botão acima pede a permissão.
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' })
      .then((p) => { if (p.state === 'granted') usarMinhaLocalizacao(true); })
      .catch(() => {});
  }

  const campo = {
    // Ao reabrir perfil/edição com o que já está salvo.
    definir(dados) {
      const d = dados || {};
      estado.definido = true;
      estado.endereco_texto = d.endereco_texto || null;
      estado.bairro = d.bairro || null;
      estado.cidade = d.cidade || null;
      estado.uf = d.uf || null;
      estado.latitude = d.latitude === null || d.latitude === undefined || d.latitude === ''
        ? null : Number(d.latitude);
      estado.longitude = d.longitude === null || d.longitude === undefined || d.longitude === ''
        ? null : Number(d.longitude);
      estado.escolhido = !!(estado.cidade || estado.endereco_texto);
      input.value = estado.endereco_texto || d.localizacao_texto || '';
      if (estado.latitude !== null && estado.longitude !== null) {
        mostrarPino(estado.latitude, estado.longitude, 15);
      }
      atualizarStatus();
    },
    // Ao salvar: resumo público + endereço estruturado + coordenadas.
    obter() {
      const digitado = input.value.trim();
      return {
        // Resumo público nunca é o endereço exato escolhido da lista/
        // reverso; texto livre digitado à mão continua valendo como
        // resumo (comportamento anterior, sem escolha estruturada).
        localizacao_texto: resumo() || (estado.escolhido ? null : digitado) || null,
        endereco_texto: estado.endereco_texto || digitado || null,
        bairro: estado.bairro,
        cidade: estado.cidade,
        uf: estado.uf,
        latitude: estado.latitude,
        longitude: estado.longitude,
      };
    },
    // Quando o formulário sai de uma área escondida (edição do projeto).
    atualizarMapa() { if (mapa) mapa.invalidateSize(); },
  };
  camposEndereco[containerId] = campo;
  return campo;
}
