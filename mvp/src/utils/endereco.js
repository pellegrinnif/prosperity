// Endereço com autocomplete e mapa (13 dez 2026).
//
// A pessoa digita o endereço no cadastro/perfil/projeto, escolhe da lista
// de locais correspondentes (OpenStreetMap/Nominatim), vê o ponto no mapa
// (Leaflet, vendorado em public/vendor/leaflet) e pode arrastar o pino ou
// tocar no mapa para ajustar. Guardamos endereço, bairro, cidade, UF e
// latitude/longitude (estas últimas já existiam e alimentam o match por
// raio de 1 km).
//
// Por que o servidor faz a ponte com o Nominatim (e não o navegador direto):
//   - a política de uso do Nominatim público pede identificação adequada
//     da aplicação (User-Agent válido), no máximo 1 requisição/segundo e
//     cache dos resultados — tudo isso fica centralizado aqui;
//   - a URL do serviço é configurável (NOMINATIM_URL no .env), para trocar
//     por instância própria ou provedor quando houver patrocínio, sem
//     mexer no frontend;
//   - sem CORS e com limite por IP contra abuso da rota pública (o
//     cadastro usa o autocomplete antes do login).
// Se o Nominatim falhar ou não achar nada, nada trava: a pessoa digita o
// endereço livre e marca o ponto no mapa manualmente.
//
// PRIVACIDADE: o endereço exato da pessoa nunca é público. A vitrine e o
// panorama da página de rosto só usam bairro/cidade/UF agregados; o
// endereço exato do projeto só volta para o dono (ver routes/projects.js).

const UFS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS',
  'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC',
  'SP', 'SE', 'TO',
]);

// Nome do estado (como o Nominatim devolve em address.state) -> UF.
// Reserva para quando address['ISO3166-2-lvl4'] não vem na resposta.
const UF_POR_ESTADO = {
  'acre': 'AC', 'alagoas': 'AL', 'amapá': 'AP', 'amazonas': 'AM',
  'bahia': 'BA', 'ceará': 'CE', 'distrito federal': 'DF',
  'espírito santo': 'ES', 'goiás': 'GO', 'maranhão': 'MA',
  'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG',
  'pará': 'PA', 'paraíba': 'PB', 'paraná': 'PR', 'pernambuco': 'PE',
  'piauí': 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN',
  'rio grande do sul': 'RS', 'rondônia': 'RO', 'roraima': 'RR',
  'santa catarina': 'SC', 'são paulo': 'SP', 'sergipe': 'SE',
  'tocantins': 'TO',
};

function textoLimpo(valor, max) {
  const t = String(valor ?? '').trim().replace(/\s+/g, ' ');
  if (!t) return null;
  return max && t.length > max ? t.slice(0, max).trim() : t;
}

// Coordenada válida ou null (nunca NaN para o banco).
function coordenada(valor, min, max) {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = Number(valor);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}
const latitudeValida = (v) => coordenada(v, -90, 90);
const longitudeValida = (v) => coordenada(v, -180, 180);

// UF a partir do bloco address do Nominatim: primeiro o código ISO
// ("BR-SP"), depois o nome do estado. Sem correspondência segura, null —
// nunca inventar estado.
function ufDoEndereco(address) {
  const iso = String((address && address['ISO3166-2-lvl4']) || '').toUpperCase();
  const m = iso.match(/^BR-([A-Z]{2})$/);
  if (m && UFS.has(m[1])) return m[1];
  const estado = String((address && address.state) || '').trim().toLowerCase();
  return UF_POR_ESTADO[estado] || null;
}

function cidadeDoEndereco(address) {
  if (!address) return null;
  return textoLimpo(
    address.city || address.town || address.municipality ||
    address.village || address.city_district || address.county, 120);
}

function bairroDoEndereco(address) {
  if (!address) return null;
  return textoLimpo(
    address.suburb || address.neighbourhood || address.quarter ||
    address.city_district || address.district, 120);
}

// Monta o endereço formatado a partir das partes já conhecidas:
// "Rua X, 123, Bairro - Cidade/UF - 15000-000". Parte ausente é omitida.
function formatarEndereco({ logradouro, numero, bairro, cidade, uf, cep } = {}) {
  const partes = [];
  if (logradouro) partes.push(numero ? `${logradouro}, ${numero}` : logradouro);
  if (bairro && bairro !== cidade) partes.push(bairro);
  if (cidade) partes.push(uf ? `${cidade}/${uf}` : cidade);
  else if (uf) partes.push(uf);
  if (cep) partes.push(cep);
  return textoLimpo(partes.join(' - ').replace(' - ', ', '), 500);
}

// Endereço formatado para guardar/mostrar a partir do bloco address do
// Nominatim. Sem rua (ponto no mapa em área rural, por exemplo), monta
// com o que houver; sem nada, usa o display_name.
function montarEndereco(address, displayName) {
  const a = address || {};
  return formatarEndereco({
    logradouro: textoLimpo(a.road || a.pedestrian || a.footway || a.path),
    numero: textoLimpo(a.house_number),
    bairro: bairroDoEndereco(a),
    cidade: cidadeDoEndereco(a),
    uf: ufDoEndereco(a),
    cep: textoLimpo(a.postcode),
  }) || textoLimpo(displayName, 500);
}

// Um item da busca do Nominatim -> formato da nossa tela/API.
// Devolve null para item sem coordenadas válidas.
function parseResultado(item) {
  if (!item) return null;
  const latitude = latitudeValida(item.lat);
  const longitude = longitudeValida(item.lon);
  if (latitude === null || longitude === null) return null;
  const address = item.address || {};
  return {
    rotulo: textoLimpo(item.display_name, 300) || montarEndereco(address),
    endereco: montarEndereco(address, item.display_name),
    logradouro: textoLimpo(
      address.road || address.pedestrian || address.footway || address.path),
    numero: textoLimpo(address.house_number),
    bairro: bairroDoEndereco(address),
    cidade: cidadeDoEndereco(address),
    uf: ufDoEndereco(address),
    cep: textoLimpo(address.postcode),
    latitude,
    longitude,
  };
}

// Resposta do reverse do Nominatim -> mesmo formato (ou null).
function parseReverso(json) {
  if (!json || json.error) return null;
  return parseResultado(json);
}

// "Bairro, Cidade/UF" para o localizacao_texto de sempre (listas e
// vitrine mostram isso; o endereço exato fica guardado à parte).
function localizacaoCurta({ bairro, cidade, uf } = {}) {
  const partes = [];
  if (bairro && bairro !== cidade) partes.push(bairro);
  if (cidade) partes.push(uf ? `${cidade}/${uf}` : cidade);
  else if (uf) partes.push(uf);
  return partes.length ? partes.join(', ') : null;
}

// Sanitiza o endereço estruturado vindo do cliente. Devolve null quando
// nenhum campo de endereço foi enviado (cliente antigo: não mexe no que
// está guardado); campo enviado vazio vira null (limpar de propósito).
function sanitizarEndereco(body) {
  if (!body) return null;
  const campos = ['endereco_texto', 'bairro', 'cidade', 'uf'];
  if (!campos.some((c) => body[c] !== undefined)) return null;
  const ufBruta = textoLimpo(body.uf, 2);
  return {
    endereco_texto: textoLimpo(body.endereco_texto, 500),
    bairro: textoLimpo(body.bairro, 120),
    cidade: textoLimpo(body.cidade, 120),
    uf: ufBruta && UFS.has(ufBruta.toUpperCase()) ? ufBruta.toUpperCase() : null,
  };
}

// Grava o endereço estruturado (colunas da db/migration-endereco.sql).
// Sem a migração aplicada (42703), devolve false sem quebrar o fluxo —
// localizacao_texto + latitude/longitude continuam gravados como antes.
const TABELAS_ENDERECO = new Set(['usuarios', 'projetos']);
async function salvarEndereco(db, tabela, id, endereco) {
  if (!endereco || !TABELAS_ENDERECO.has(tabela)) return false;
  try {
    await db.query(
      `UPDATE ${tabela}
          SET endereco_texto = $1, bairro = $2, cidade = $3, uf = $4
        WHERE id = $5`,
      [endereco.endereco_texto, endereco.bairro, endereco.cidade, endereco.uf, id]
    );
    return true;
  } catch (err) {
    if (err.code === '42703') return false; // migração não aplicada
    throw err;
  }
}

// ---- Cliente do Nominatim (cache + throttle de 1 req/s) ----

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map(); // chave -> { quando, valor }
let ultimaChamadaEm = 0;
let filaChamadas = Promise.resolve();

function urlNominatim() {
  return (process.env.NOMINATIM_URL || 'https://nominatim.openstreetmap.org')
    .replace(/\/+$/, '');
}

function agenteNominatim() {
  const contato = textoLimpo(process.env.NOMINATIM_CONTATO);
  return 'PlataformaProsperidade-MVP/1.0 (projeto comunitario' +
    (contato ? '; contato: ' + contato : '') + ')';
}

// Serializa as chamadas respeitando o limite de 1 requisição/segundo da
// política do Nominatim público (com folga de 100 ms).
function comThrottle(tarefa) {
  const executar = async () => {
    const espera = ultimaChamadaEm + 1100 - Date.now();
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    ultimaChamadaEm = Date.now();
    return tarefa();
  };
  const resultado = filaChamadas.then(executar, executar);
  filaChamadas = resultado.catch(() => {});
  return resultado;
}

async function chamarNominatim(caminho, params, fetchImpl) {
  const chave = caminho + '?' + new URLSearchParams(params).toString();
  const emCache = cache.get(chave);
  if (emCache && Date.now() - emCache.quando < CACHE_TTL_MS) return emCache.valor;

  const buscar = fetchImpl || fetch;
  const valor = await comThrottle(async () => {
    const controle = new AbortController();
    const tempo = setTimeout(() => controle.abort(), 8000);
    try {
      const res = await buscar(urlNominatim() + '/' + chave, {
        headers: {
          'User-Agent': agenteNominatim(),
          'Accept-Language': 'pt-BR',
        },
        signal: controle.signal,
      });
      if (!res.ok) throw new Error('Nominatim respondeu HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(tempo);
    }
  });

  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(chave, { quando: Date.now(), valor });
  return valor;
}

// ---- Número do logradouro digitado pela pessoa (13 dez 2026) ----
//
// Caso real da validação no Dell: "avenida miguel damha, 2001" não
// retornava resultado útil — o Nominatim nem sempre acha o endereço
// com o número no formato digitado (e o número exato pode nem estar
// mapeado no OpenStreetMap). Tratamento: detectar o número, buscar
// primeiro como digitado (se o serviço devolver o número exato, ele
// vence); se não vier nada útil, buscar o logradouro sem o número e
// compor o endereço final com o número que a pessoa digitou. O pino
// fica no logradouro e a tela orienta arrastar para o ponto exato.

// Token de número: "2001", "2001A" ou com milhar "2.001". CEP
// ("15015-300") não casa: os padrões exigem separador antes e fim,
// vírgula ou " - " depois — nunca "-dígito" colado.
const TOKEN_NUMERO = String.raw`(\d{1,3}(?:\.\d{3})+[a-zA-Z]?|\d{1,6}[a-zA-Z]?)`;

function limparSemNumero(texto) {
  return texto
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/,\s*,/g, ',')
    .replace(/^[\s,;-]+|[\s,;-]+$/g, '')
    .trim();
}

// Separa o número do logradouro do texto digitado.
// Devolve { numero, semNumero }: numero null quando não há número
// reconhecível (aí semNumero é o próprio texto). Padrões, nesta ordem:
//   "av. X nº 2001" / "rua X, n. 2001"  (marcador nº/n°/n.)
//   "rua X, 2001" / "rua X, 2001 - Bairro" / "rua X, 2001, Bairro, Cidade"
//   "2001 avenida X" / "2001, avenida X"  (número no começo)
//   "avenida X 2001"  (número solto no fim; exige 2+ palavras antes e
//     a palavra anterior não pode ser sigla de rodovia/UF, p/ não
//     mutilar "Rodovia BR 153" — e mesmo assim a busca original vai
//     primeiro, então o risco é só o de uma segunda tentativa)
function extrairNumeroLogradouro(consulta) {
  const texto = textoLimpo(consulta, 200);
  if (!texto) return { numero: null, semNumero: texto };
  const padroes = [
    new RegExp(String.raw`(?:^|[\s,;])(?:n[º°]\.?|n\.)\s*` + TOKEN_NUMERO +
      String.raw`(?=$|[\s,;]|\s+-\s)`, 'i'),
    new RegExp(String.raw`,\s*` + TOKEN_NUMERO +
      String.raw`(?=$|\s*[,;]|\s+-\s|\s+-[^\d\s])`, 'i'),
    new RegExp(String.raw`^` + TOKEN_NUMERO + String.raw`[\s,]+(?=[a-zà-ÿ])`, 'i'),
    new RegExp(String.raw`\s` + TOKEN_NUMERO + String.raw`$`, 'i'),
  ];
  for (let i = 0; i < padroes.length; i++) {
    const m = texto.match(padroes[i]);
    if (!m) continue;
    const numero = m[1].replace(/\./g, '').toUpperCase();
    const semNumero = limparSemNumero(
      texto.slice(0, m.index) + ' ' + texto.slice(m.index + m[0].length));
    // O que sobra precisa continuar sendo um lugar buscável.
    if (!/[a-zà-ÿ]/i.test(semNumero) || semNumero.length < 3) continue;
    if (i === 2 && semNumero.split(' ').length < 2) continue; // começo
    if (i === 3) { // solto no fim: proteções contra nome de via
      const palavras = semNumero.split(' ');
      const anterior = palavras[palavras.length - 1];
      if (palavras.length < 2) continue;
      // "Rodovia BR 153" / "SP 310": sigla de rodovia não é logradouro.
      if (anterior.toUpperCase() === 'BR' || UFS.has(anterior.toUpperCase())) continue;
      if (/^\d+$/.test(anterior)) continue;
    }
    return { numero, semNumero };
  }
  return { numero: null, semNumero: texto };
}

// Compõe o endereço final com o número digitado quando o resultado do
// Nominatim é só o logradouro (sem house_number): "Avenida Miguel
// Damha, 2001, Bairro - Cidade/UF". Marca numero_informado para a tela
// avisar que o pino está no logradouro. Não mexe quando o serviço já
// trouxe número (exato ou não) nem quando o número já faz parte do
// nome da via ("BR-153", "Rua Projetada 2") — nada de duplicar.
function comporEnderecoComNumero(resultado, numero) {
  if (!resultado || !numero || !resultado.logradouro || resultado.numero) {
    return resultado;
  }
  const noNome = new RegExp(
    String.raw`(?:^|[^\d])` + numero.replace(/[a-zA-Z]$/, '') + String.raw`(?:[^\d]|$)`);
  if (noNome.test(resultado.logradouro)) return resultado;
  const endereco = formatarEndereco({ ...resultado, numero });
  if (!endereco) return resultado;
  return { ...resultado, endereco, rotulo: endereco, numero_informado: numero };
}

async function consultarBusca(q, fetchImpl) {
  const json = await chamarNominatim('search', {
    q,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '6',
    countrycodes: 'br',
    'accept-language': 'pt-BR',
  }, fetchImpl);
  const lista = Array.isArray(json) ? json : [];
  return lista.map(parseResultado).filter(Boolean);
}

// Busca de endereços no Brasil (autocomplete). Devolve até 6 resultados
// já no nosso formato; lança erro em falha do serviço (a rota traduz
// para mensagem amigável e a tela segue manual).
async function buscarEnderecos(consulta, opcoes = {}) {
  const q = textoLimpo(consulta, 200);
  if (!q || q.length < 3) return [];
  const { numero, semNumero } = extrairNumeroLogradouro(q);
  let resultados = await consultarBusca(q, opcoes.fetchImpl);
  // Com número digitado e nada útil (vazio ou nenhum logradouro),
  // tenta o logradouro sem o número — o número volta na composição.
  const util = resultados.some((r) => r.logradouro);
  if (numero && !util && semNumero && semNumero !== q && semNumero.length >= 3) {
    const segunda = await consultarBusca(semNumero, opcoes.fetchImpl);
    if (segunda.length) resultados = segunda;
  }
  if (numero) {
    resultados = resultados.map((r) => comporEnderecoComNumero(r, numero));
    // Resultado com o número exato mapeado vem primeiro.
    resultados.sort((a, b) => (b.numero === numero) - (a.numero === numero));
  }
  return resultados;
}

// Endereço reverso (pino arrastado/tocado no mapa). Null se não achar.
async function reverterEndereco(latitude, longitude, opcoes = {}) {
  const lat = latitudeValida(latitude);
  const lng = longitudeValida(longitude);
  if (lat === null || lng === null) return null;
  const json = await chamarNominatim('reverse', {
    lat: String(lat),
    lon: String(lng),
    format: 'jsonv2',
    addressdetails: '1',
    zoom: '18',
    'accept-language': 'pt-BR',
  }, opcoes.fetchImpl);
  return parseReverso(json);
}

module.exports = {
  UFS,
  latitudeValida,
  longitudeValida,
  ufDoEndereco,
  montarEndereco,
  parseResultado,
  parseReverso,
  localizacaoCurta,
  sanitizarEndereco,
  salvarEndereco,
  extrairNumeroLogradouro,
  comporEnderecoComNumero,
  buscarEnderecos,
  reverterEndereco,
  // Só para os testes: limpa cache/throttle entre cenários.
  _limparCache: () => { cache.clear(); ultimaChamadaEm = 0; },
};
