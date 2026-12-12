// Teste da extração determinística (fallback, sem IA) e da classificação
// de categorias de recursos pelo dicionário (sem banco, sem rede).
// Rode com: node test/extracao.test.js
const assert = require('node:assert');
const { separarItens, extrairFallback } = require('../src/utils/extracao');
const { classificarCategoria } = require('../src/utils/recursos');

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
