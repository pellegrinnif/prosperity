// Testes do endereço com mapa (13 dez 2026): parsing das respostas do
// Nominatim (simuladas — sem rede), sanitização do endereço estruturado,
// gravação com/sem a migração e busca/reverso com fetch mockado.
const assert = require('assert');
const {
  parseResultado, parseReverso, montarEndereco, localizacaoCurta,
  sanitizarEndereco, salvarEndereco, buscarEnderecos, reverterEndereco,
  extrairNumeroLogradouro, comporEnderecoComNumero,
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

// Número do logradouro digitado (validação no Dell, 13 dez 2026:
// "avenida miguel damha, 2001" não retornava resultado útil).
assert.deepStrictEqual(extrairNumeroLogradouro('avenida miguel damha, 2001'),
  { numero: '2001', semNumero: 'avenida miguel damha' });
assert.deepStrictEqual(extrairNumeroLogradouro('avenida miguel damha 2001'),
  { numero: '2001', semNumero: 'avenida miguel damha' });
assert.deepStrictEqual(extrairNumeroLogradouro('Av. Miguel Damha nº 2001'),
  { numero: '2001', semNumero: 'Av. Miguel Damha' });
assert.deepStrictEqual(extrairNumeroLogradouro('rua das flores, n. 25'),
  { numero: '25', semNumero: 'rua das flores' });
assert.deepStrictEqual(
  extrairNumeroLogradouro('Avenida Paulista, 1000 - Bela Vista, São Paulo'),
  { numero: '1000', semNumero: 'Avenida Paulista - Bela Vista, São Paulo' });
assert.deepStrictEqual(
  extrairNumeroLogradouro('Rua Bernardino de Campos, 200, Centro, São José do Rio Preto'),
  { numero: '200', semNumero: 'Rua Bernardino de Campos, Centro, São José do Rio Preto' });
assert.deepStrictEqual(extrairNumeroLogradouro('2001 avenida miguel damha'),
  { numero: '2001', semNumero: 'avenida miguel damha' });
assert.deepStrictEqual(extrairNumeroLogradouro('rua X, 2.001'),
  { numero: '2001', semNumero: 'rua X' });
// Sem número: texto intacto. Nome de via com número não é mutilado
// no padrão solto ("Rodovia BR 153", "Rua 15 de Novembro"), e CEP
// não vira número de logradouro.
assert.deepStrictEqual(extrairNumeroLogradouro('avenida miguel damha'),
  { numero: null, semNumero: 'avenida miguel damha' });
assert.deepStrictEqual(extrairNumeroLogradouro('Rua 15 de Novembro'),
  { numero: null, semNumero: 'Rua 15 de Novembro' });
assert.deepStrictEqual(extrairNumeroLogradouro('Rodovia BR 153'),
  { numero: null, semNumero: 'Rodovia BR 153' });
assert.deepStrictEqual(extrairNumeroLogradouro('São José do Rio Preto, 15015-300'),
  { numero: null, semNumero: 'São José do Rio Preto, 15015-300' });
assert.deepStrictEqual(extrairNumeroLogradouro('Rua 15 de Novembro, 200'),
  { numero: '200', semNumero: 'Rua 15 de Novembro' });

// Composição: número digitado entra no endereço do logradouro achado,
// com marca para a tela avisar do pino; não duplica quando o serviço
// já trouxe número ou o número faz parte do nome da via.
const ITEM_AVENIDA = {
  display_name: 'Avenida Miguel Damha, Damha, São José do Rio Preto, São Paulo, Brasil',
  lat: '-20.8450', lon: '-49.4200',
  address: {
    road: 'Avenida Miguel Damha', suburb: 'Damha',
    city: 'São José do Rio Preto', state: 'São Paulo',
    'ISO3166-2-lvl4': 'BR-SP', country: 'Brasil', country_code: 'br',
  },
};
const composto = comporEnderecoComNumero(parseResultado(ITEM_AVENIDA), '2001');
assert.strictEqual(composto.numero_informado, '2001');
assert.ok(composto.endereco.startsWith('Avenida Miguel Damha, 2001'));
assert.ok(composto.endereco.includes('São José do Rio Preto/SP'));
assert.strictEqual(composto.rotulo, composto.endereco);
const ITEM_EXATO = JSON.parse(JSON.stringify(ITEM_AVENIDA));
ITEM_EXATO.address.house_number = '2001';
const exato = comporEnderecoComNumero(parseResultado(ITEM_EXATO), '2001');
assert.strictEqual(exato.numero, '2001');
assert.strictEqual(exato.numero_informado, undefined);
assert.ok(exato.endereco.startsWith('Avenida Miguel Damha, 2001'));
const ITEM_RODOVIA = {
  display_name: 'BR-153, São José do Rio Preto, São Paulo, Brasil',
  lat: '-20.8000', lon: '-49.4000',
  address: { road: 'BR-153', city: 'São José do Rio Preto',
    state: 'São Paulo', 'ISO3166-2-lvl4': 'BR-SP' },
};
assert.strictEqual(
  comporEnderecoComNumero(parseResultado(ITEM_RODOVIA), '153').numero_informado,
  undefined);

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

  // Busca com número: se o Nominatim não acha com o número, busca o
  // logradouro sem ele e compõe o endereço com o número digitado.
  _limparCache();
  const consultas = [];
  const fetchSemNumero = async (url) => {
    const q = new URL(url).searchParams.get('q');
    consultas.push(q);
    return { ok: true, json: async () => (q.includes('2001') ? [] : [ITEM_AVENIDA]) };
  };
  const comNumero = await buscarEnderecos('avenida miguel damha, 2001',
    { fetchImpl: fetchSemNumero });
  assert.deepStrictEqual(consultas,
    ['avenida miguel damha, 2001', 'avenida miguel damha']);
  assert.strictEqual(comNumero.length, 1);
  assert.strictEqual(comNumero[0].numero_informado, '2001');
  assert.ok(comNumero[0].endereco.startsWith('Avenida Miguel Damha, 2001'));
  assert.strictEqual(comNumero[0].cidade, 'São José do Rio Preto');

  // Se o serviço devolve o número exato, ele vence: uma busca só,
  // sem marca de numero_informado, e o exato vem primeiro na lista.
  _limparCache();
  let chamadasExato = 0;
  const fetchExato = async () => {
    chamadasExato++;
    return { ok: true, json: async () => [ITEM_AVENIDA, ITEM_EXATO] };
  };
  const achouExato = await buscarEnderecos('avenida miguel damha, 2001',
    { fetchImpl: fetchExato });
  assert.strictEqual(chamadasExato, 1);
  assert.strictEqual(achouExato[0].numero, '2001');
  assert.strictEqual(achouExato[0].numero_informado, undefined);
  assert.strictEqual(achouExato[1].numero_informado, '2001');

  // Sem número digitado, comportamento de sempre: uma busca só.
  _limparCache();
  let chamadasSem = 0;
  const fetchSem = async () => {
    chamadasSem++;
    return { ok: true, json: async () => [ITEM_AVENIDA] };
  };
  const semNumero = await buscarEnderecos('avenida miguel damha',
    { fetchImpl: fetchSem });
  assert.strictEqual(chamadasSem, 1);
  assert.strictEqual(semNumero[0].numero_informado, undefined);
  assert.ok(!semNumero[0].endereco.includes('2001'));

  console.log('endereco.test.js: OK');
})().catch((e) => { console.error(e); process.exit(1); });
