// Testes do endereço com mapa (13 dez 2026): parsing das respostas do
// Nominatim (simuladas — sem rede), sanitização do endereço estruturado,
// gravação com/sem a migração e busca/reverso com fetch mockado.
const assert = require('assert');
const {
  parseResultado, parseReverso, montarEndereco, localizacaoCurta,
  sanitizarEndereco, salvarEndereco, buscarEnderecos, reverterEndereco,
  latitudeValida, longitudeValida, _limparCache,
} = require('../src/utils/endereco');

// Resposta simulada da busca do Nominatim (São José do Rio Preto/SP).
const ITEM_BUSCA = {
  display_name: 'Rua Bernardino de Campos, Centro, São José do Rio Preto, São Paulo, 15015-300, Brasil',
  lat: '-20.8117000',
  lon: '-49.3764000',
  address: {
    road: 'Rua Bernardino de Campos',
    suburb: 'Centro',
    city: 'São José do Rio Preto',
    state: 'São Paulo',
    'ISO3166-2-lvl4': 'BR-SP',
    postcode: '15015-300',
    country: 'Brasil',
    country_code: 'br',
  },
};

const r = parseResultado(ITEM_BUSCA);
assert.strictEqual(r.cidade, 'São José do Rio Preto');
assert.strictEqual(r.uf, 'SP');
assert.strictEqual(r.bairro, 'Centro');
assert.strictEqual(r.latitude, -20.8117);
assert.strictEqual(r.longitude, -49.3764);
assert.ok(r.endereco.includes('Rua Bernardino de Campos'));
assert.ok(r.endereco.includes('São José do Rio Preto/SP'));
assert.strictEqual(localizacaoCurta(r), 'Centro, São José do Rio Preto/SP');

// Sem código ISO, a UF sai do nome do estado; estado desconhecido não inventa UF.
const semIso = JSON.parse(JSON.stringify(ITEM_BUSCA));
delete semIso.address['ISO3166-2-lvl4'];
assert.strictEqual(parseResultado(semIso).uf, 'SP');
semIso.address.state = 'Estado Inventado';
assert.strictEqual(parseResultado(semIso).uf, null);

// Cidade pequena pode vir como town/municipality; bairro como neighbourhood.
const interior = parseResultado({
  display_name: 'Praça Central, Centro, Mirassol, São Paulo, Brasil',
  lat: '-20.8194', lon: '-49.5169',
  address: {
    road: 'Praça Central', neighbourhood: 'Centro', town: 'Mirassol',
    state: 'São Paulo', 'ISO3166-2-lvl4': 'BR-SP',
  },
});
assert.strictEqual(interior.cidade, 'Mirassol');
assert.strictEqual(interior.bairro, 'Centro');

// Item sem coordenadas válidas é descartado; reverso com erro vira null.
assert.strictEqual(parseResultado({ lat: 'x', lon: 'y', address: {} }), null);
assert.strictEqual(parseResultado(null), null);
assert.strictEqual(parseReverso({ error: 'Unable to geocode' }), null);
assert.strictEqual(parseReverso(null), null);

// Endereço montado sem rua usa o que houver; sem nada, o display_name.
assert.strictEqual(
  montarEndereco({ city: 'Campinas', state: 'São Paulo', 'ISO3166-2-lvl4': 'BR-SP' }),
  'Campinas/SP');
assert.strictEqual(montarEndereco({}, 'Algum lugar'), 'Algum lugar');
assert.strictEqual(localizacaoCurta({ cidade: 'Campinas', uf: 'SP' }), 'Campinas/SP');
assert.strictEqual(localizacaoCurta({}), null);

// Coordenadas: fora da faixa ou texto viram null (nunca NaN p/ o banco).
assert.strictEqual(latitudeValida('-20.8115'), -20.8115);
assert.strictEqual(latitudeValida(91), null);
assert.strictEqual(longitudeValida('abc'), null);
assert.strictEqual(longitudeValida(''), null);
assert.strictEqual(longitudeValida(null), null);

// Sanitização: cliente antigo (sem campos) -> null (não mexe no guardado);
// UF inválida vira null; textos são aparados e limitados.
assert.strictEqual(sanitizarEndereco({ nome: 'x' }), null);
assert.strictEqual(sanitizarEndereco(null), null);
assert.deepStrictEqual(
  sanitizarEndereco({ endereco_texto: '  Rua X, 10 ', bairro: 'Centro',
    cidade: 'São José do Rio Preto', uf: 'sp' }),
  { endereco_texto: 'Rua X, 10', bairro: 'Centro',
    cidade: 'São José do Rio Preto', uf: 'SP' });
assert.strictEqual(sanitizarEndereco({ cidade: 'X', uf: 'XX' }).uf, null);
assert.deepStrictEqual(
  sanitizarEndereco({ endereco_texto: '', bairro: '', cidade: '', uf: '' }),
  { endereco_texto: null, bairro: null, cidade: null, uf: null });

// salvarEndereco: grava quando a migração existe; sem ela (42703)
// devolve false sem quebrar; tabela fora da lista nunca executa.
(async () => {
  const chamadas = [];
  const dbOk = { query: async (sql, params) => { chamadas.push([sql, params]); } };
  const endereco = { endereco_texto: 'Rua X, 10', bairro: 'Centro',
    cidade: 'São José do Rio Preto', uf: 'SP' };
  assert.strictEqual(await salvarEndereco(dbOk, 'usuarios', 7, endereco), true);
  assert.ok(chamadas[0][0].includes('UPDATE usuarios'));
  assert.deepStrictEqual(chamadas[0][1],
    ['Rua X, 10', 'Centro', 'São José do Rio Preto', 'SP', 7]);

  const dbSemMigracao = { query: async () => {
    const e = new Error('column "endereco_texto" does not exist');
    e.code = '42703';
    throw e;
  } };
  assert.strictEqual(
    await salvarEndereco(dbSemMigracao, 'projetos', 3, endereco), false);
  assert.strictEqual(await salvarEndereco(dbOk, 'usuarios; DROP', 1, endereco), false);
  assert.strictEqual(await salvarEndereco(dbOk, 'usuarios', 1, null), false);

  // Busca com fetch mockado: monta a URL certa (Brasil, pt-BR, limite),
  // identifica a aplicação e devolve já parseado. Segunda chamada igual
  // vem do cache (sem nova requisição).
  _limparCache();
  let requisicoes = [];
  const fetchBusca = async (url, opcoes) => {
    requisicoes.push([url, opcoes]);
    return { ok: true, json: async () => [ITEM_BUSCA, { lat: 'x' }] };
  };
  const achados = await buscarEnderecos('Rua Bernardino de Campos, Rio Preto',
    { fetchImpl: fetchBusca });
  assert.strictEqual(achados.length, 1); // item inválido descartado
  assert.strictEqual(achados[0].cidade, 'São José do Rio Preto');
  assert.ok(requisicoes[0][0].includes('/search?'));
  assert.ok(requisicoes[0][0].includes('countrycodes=br'));
  assert.ok(requisicoes[0][0].includes('addressdetails=1'));
  assert.ok(requisicoes[0][1].headers['User-Agent'].includes('PlataformaProsperidade'));
  const deNovo = await buscarEnderecos('Rua Bernardino de Campos, Rio Preto',
    { fetchImpl: fetchBusca });
  assert.strictEqual(deNovo.length, 1);
  assert.strictEqual(requisicoes.length, 1); // cache

  // Consulta curta nem chama o serviço.
  assert.deepStrictEqual(await buscarEnderecos('ab', { fetchImpl: fetchBusca }), []);
  assert.strictEqual(requisicoes.length, 1);

  // Reverso com fetch mockado; coordenada inválida nem chama.
  _limparCache();
  const fetchReverso = async (url) => {
    requisicoes.push([url]);
    return { ok: true, json: async () => ITEM_BUSCA };
  };
  const reverso = await reverterEndereco(-20.8117, -49.3764,
    { fetchImpl: fetchReverso });
  assert.strictEqual(reverso.cidade, 'São José do Rio Preto');
  assert.strictEqual(reverso.uf, 'SP');
  assert.strictEqual(await reverterEndereco(999, 0, { fetchImpl: fetchReverso }), null);

  // Falha do serviço sobe como erro (a rota traduz p/ mensagem amigável).
  _limparCache();
  await assert.rejects(
    buscarEnderecos('algum lugar distante', {
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    }),
    /HTTP 503/);

  console.log('endereco.test.js: OK');
})().catch((e) => { console.error(e); process.exit(1); });
