// Teste da extração determinística (fallback, sem IA) e da classificação
// de categorias de recursos pelo dicionário (sem banco, sem rede).
// Rode com: node test/extracao.test.js
const assert = require('node:assert');
const { separarItens, extrairFallback, limparRotulo } = require('../src/utils/extracao');
const { classificarCategoria } = require('../src/utils/recursos');
const { textoOriginal } = require('../src/utils/normalize');

// --- Texto original do bloco único (13 dez 2026) ---
assert.strictEqual(textoOriginal(undefined), undefined); // não enviado: manter o atual
assert.strictEqual(textoOriginal(null), null);
assert.strictEqual(textoOriginal('   '), null);
assert.strictEqual(textoOriginal('  eu sei pintar  '), 'eu sei pintar');
assert.strictEqual(textoOriginal('a'.repeat(6000)).length, 5000);

// --- Separação de itens do texto livre/ditado ---
assert.deepStrictEqual(
  separarItens('eu sei pintar parede e fazer alvenaria, também cozinho'),
  ['pintar parede', 'fazer alvenaria', 'cozinho']
);
assert.deepStrictEqual(
  separarItens('precisamos de pedreiros, pintores e jardineiros'),
  ['pedreiros', 'pintores', 'jardineiros']
);
assert.deepStrictEqual(
  separarItens('tenho ferramentas; pincéis\numa caminhonete'),
  ['ferramentas', 'pincéis', 'caminhonete']
);
assert.deepStrictEqual(separarItens(''), []);
assert.deepStrictEqual(separarItens('   '), []);
// Deduplica pela forma normalizada.
assert.deepStrictEqual(separarItens('pintor, Pintor, pintores'), ['pintor']);

// Exemplo real (12 dez 2026): no fallback, nenhum item pode começar com
// "sei"/"também sei" — o fragmento "sei instalar" da tela não se repete.
// (Juntar "c#" à habilidade e completar "instalar" é trabalho do prompt
// da IA; o fallback determinístico só separa e limpa prefixos.)
const exemploReal = separarItens(
  'sei programar nas linguagens python e c# e também sei instalar e configurar computadores'
);
assert.deepStrictEqual(exemploReal, [
  'programar nas linguagens python',
  'c#',
  'instalar',
  'configurar computadores',
]);
assert.ok(exemploReal.every((item) => !/^(e\s+)?tamb[ée]m\s+sei\b|^sei\b/i.test(item)));

// Prefixos novos e combinações ("consigo", "e também sei", "eu consigo").
assert.deepStrictEqual(
  separarItens('consigo fazer bolo, e também sei bordado'),
  ['fazer bolo', 'bordado']
);
assert.deepStrictEqual(
  separarItens('eu consigo consertar bicicleta e também consigo pintar portão'),
  ['consertar bicicleta', 'pintar portão']
);

// --- Extração de habilidades: CBO do mapa curado, sem inventar código ---
const hab = extrairFallback('precisamos de pedreiros, pintores e alguém de bordado', 'habilidades');
assert.strictEqual(hab.length, 3);
assert.deepStrictEqual(hab[0], { texto: 'pedreiros', cbo_codigo: '7152-10', cbo_titulo: 'Pedreiro', origem: 'mapa' });
assert.strictEqual(hab[1].cbo_codigo, '7166-10');
assert.strictEqual(hab[2].cbo_codigo, null); // bordado: sem correspondência segura
assert.strictEqual(hab[2].origem, null);

// Plural de expressão também casa com o mapa ("auxiliares de cozinha").
const aux = extrairFallback('auxiliares de cozinha', 'habilidades');
assert.strictEqual(aux[0].cbo_codigo, '5135-05');

// Regressão do caso real (13 dez 2026, Dell): habilidades de um projeto de
// ação beneficente de Natal saíram TODAS sem CBO no caminho determinístico.
// Com o mapa ampliado, sinônimos/formas de ação e contenção, cada item deve
// sair com código — e a frase de contexto não vira item nem gruda no anterior.
const casoReal = extrairFallback(
  'cantores, atores e dançarinos, canto, atuação como ator, execução musical, ' +
    'realização de serviços gerais Além das habilidades já informadas, ' +
    'vamos precisar também de montadores de palco e ' +
    'infraestrutura de som em montagem de backstage para som.',
  'habilidades'
);
// 15 dez 2026: rótulos limpos e duplicidades fundidas por CBO
// (cantores+canto, atores+atuação como ator viram um item cada).
assert.deepStrictEqual(
  casoReal.map((i) => [i.texto, i.cbo_codigo]),
  [
    ['canto', '2627-05'],
    ['ator', '2625-05'],
    ['dançarinos', '3761-10'],
    ['execução musical', '2627-10'],
    ['serviços gerais', '5143-25'],
    ['montadores de palco', '3742-05'],
    ['infraestrutura de som', '3741-05'],
  ]
);
assert.strictEqual(
  limparRotulo('realização de serviços gerais Além das habilidades já informadas'),
  'serviços gerais'
);
assert.strictEqual(limparRotulo('vamos precisar também de montadores de palco'), 'montadores de palco');
assert.strictEqual(
  limparRotulo('infraestrutura de som em montagem de backstage para som'),
  'infraestrutura de som'
);
assert.ok(casoReal.every((i) => i.origem === 'mapa' && i.cbo_titulo));

// --- Extração de recursos: categoria pelo dicionário ---
const rec = extrairFallback('temos tintas, madeira e uma caminhonete', 'recursos');
assert.deepStrictEqual(rec.map((r) => r.categoria), ['materiais', 'materiais', 'transporte']);
assert.ok(rec.every((r) => r.origem === 'dicionario'));

// --- Dicionário de categorias (itens do seed e casos típicos) ---
const casos = {
  'ferramentas': 'ferramentas_equipamentos',
  'pincéis': 'ferramentas_equipamentos',
  'panelas': 'ferramentas_equipamentos',
  'fogão': 'ferramentas_equipamentos',
  'ferramentas de jardinagem': 'ferramentas_equipamentos',
  'sementes': 'materiais',
  'madeira': 'materiais',
  'caibros': 'materiais',
  'tintas': 'materiais',
  'cimento': 'materiais',
  'areia': 'materiais',
  'ingredientes': 'materiais',
  'adubo': 'materiais',
  'carro de som': 'divulgacao_comunicacao',
  'panfletos': 'divulgacao_comunicacao',
  'salão da igreja': 'espaco',
  'terreno': 'espaco',
  'voluntários': 'humano_tempo',
  'tempo livre': 'humano_tempo',
  'dinheiro': 'financeiro',
  'patrocínio': 'financeiro',
  'advogado': 'juridico_legal',
  'documentação': 'juridico_legal',
  'caminhonete': 'transporte',
  'frete': 'transporte',
};
for (const [texto, categoria] of Object.entries(casos)) {
  assert.strictEqual(classificarCategoria(texto).categoria, categoria, texto);
}
// Sem correspondência: 'outros', sem origem (nunca força uma categoria).
assert.deepStrictEqual(classificarCategoria('xyzzy'), { categoria: 'outros', origem: null });
assert.deepStrictEqual(classificarCategoria(''), { categoria: 'outros', origem: null });

console.log('Teste extração OK: fallback de habilidades/recursos e dicionário de categorias.');
