// Teste da pontuação do match graduado (sem banco, sem rede).
// Rode com: node test/match.test.js
const assert = require('node:assert');
const { pontuarMatch, PESOS } = require('../src/utils/match');
const { normalizar } = require('../src/utils/normalize');

// Item de habilidade com CBO (como vem de classificacoes_cbo[_projeto]).
function hab(texto, codigo) {
  return { texto_original: texto, texto_norm: normalizar(texto), cbo_codigo: codigo || null };
}
// Item de recurso com categoria (como vem de categorias_recursos).
function rec(texto, categoria) {
  return { texto_original: texto, texto_norm: normalizar(texto), categoria: categoria || null };
}

// --- Habilidades: exato > família > subgrupo > palavra-chave ---
// Código exato (pedreiro 7152-10 dos dois lados).
let r = pontuarMatch(
  { habilidades: [hab('pedreiro', '7152-10')], recursos: [] },
  { habilidades: [hab('pedreiros', '7152-10')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.cbo_exato);
assert.ok(r.motivo.includes('pedreiros (CBO 7152-10)'), r.motivo);

// Mesma família (7152), ocupação diferente: 7152-10 x 7152-05 (exemplo de
// código da mesma família só para o teste de pontuação).
r = pontuarMatch(
  { habilidades: [hab('pedreiro', '7152-10')], recursos: [] },
  { habilidades: [hab('pedreiro de acabamento', '7152-05')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.cbo_familia);
assert.ok(r.motivo.includes('mesma família CBO 7152'), r.motivo);

// Mesmo subgrupo (715), família diferente: pedreiro 7152-10 x carpinteiro 7155-05.
r = pontuarMatch(
  { habilidades: [hab('carpinteiro', '7155-05')], recursos: [] },
  { habilidades: [hab('pedreiros', '7152-10')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.cbo_subgrupo);

// Palavra-chave: habilidade sem CBO continua casando por texto
// (rede de segurança — ninguém some por não ter código).
r = pontuarMatch(
  { habilidades: [hab('bordado à mão')], recursos: [] },
  { habilidades: [hab('bordado à mão')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.palavra);
assert.ok(r.motivo.includes('bordado à mão'), r.motivo);

// Atividade sem CBO casa com a ocupação pedida (equivalência curada):
// "pintura" não é ocupação, mas quem sabe pintura ajuda quem pede pintores.
r = pontuarMatch(
  { habilidades: [hab('pintura')], recursos: [] },
  { habilidades: [hab('pintores', '7166-10')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.palavra);

r = pontuarMatch(
  { habilidades: [hab('alvenaria')], recursos: [] },
  { habilidades: [hab('pedreiros', '7152-10')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.palavra);

// Prefixo comum longo: "jardinagem" ~ "jardineiro".
r = pontuarMatch(
  { habilidades: [hab('jardinagem')], recursos: [] },
  { habilidades: [hab('jardineiro', '6220-10')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.palavra);

// Ordem dos pesos: exato > família > subgrupo > palavra.
assert.ok(PESOS.habilidade.cbo_exato > PESOS.habilidade.cbo_familia);
assert.ok(PESOS.habilidade.cbo_familia > PESOS.habilidade.cbo_subgrupo);
assert.ok(PESOS.habilidade.cbo_subgrupo > PESOS.habilidade.palavra);

// Sem correspondência: score zero, motivo vazio.
r = pontuarMatch(
  { habilidades: [hab('cozinheira', '5132-05')], recursos: [] },
  { habilidades: [hab('pedreiros', '7152-10')], recursos: [] }
);
assert.strictEqual(r.score, 0);
assert.strictEqual(r.motivo, '');

// Cada item conta uma vez: uma habilidade do usuário não casa com dois
// itens do projeto.
r = pontuarMatch(
  { habilidades: [hab('pintor', '7166-10')], recursos: [] },
  { habilidades: [hab('pintores', '7166-10'), hab('pintor de obras', '7166-10')], recursos: [] }
);
assert.strictEqual(r.score, PESOS.habilidade.cbo_exato);
assert.strictEqual(r.itens_em_comum.length, 1);

// --- Recursos: categoria+palavra > palavra > só categoria ---
r = pontuarMatch(
  { habilidades: [], recursos: [rec('tintas', 'materiais')] },
  { habilidades: [], recursos: [rec('tintas', 'materiais')] }
);
assert.strictEqual(r.score, PESOS.recurso.categoria_e_palavra);
assert.ok(r.motivo.includes('tintas (materiais)'), r.motivo);

// Palavra em comum sem a mesma categoria (categoria ausente de um lado).
r = pontuarMatch(
  { habilidades: [], recursos: [rec('ferramentas', 'ferramentas_equipamentos')] },
  { habilidades: [], recursos: [rec('ferramentas de jardinagem', null)] }
);
assert.strictEqual(r.score, PESOS.recurso.palavra);

// Só a mesma categoria (itens diferentes).
r = pontuarMatch(
  { habilidades: [], recursos: [rec('cimento', 'materiais')] },
  { habilidades: [], recursos: [rec('tintas', 'materiais')] }
);
assert.strictEqual(r.score, PESOS.recurso.categoria);
assert.ok(r.motivo.includes('mesma categoria (materiais)'), r.motivo);

// 'outros' nunca casa só por categoria.
r = pontuarMatch(
  { habilidades: [], recursos: [rec('coisa rara', 'outros')] },
  { habilidades: [], recursos: [rec('outra coisa', 'outros')] }
);
assert.strictEqual(r.score, 0);

assert.ok(PESOS.recurso.categoria_e_palavra > PESOS.recurso.palavra);
assert.ok(PESOS.recurso.palavra > PESOS.recurso.categoria);

// --- Score soma habilidades e recursos; motivo cita os dois ---
r = pontuarMatch(
  {
    habilidades: [hab('pedreiro', '7152-10'), hab('pintor', '7166-10')],
    recursos: [rec('ferramentas', 'ferramentas_equipamentos')],
  },
  {
    habilidades: [hab('pedreiros', '7152-10'), hab('jardineiros', '6220-10')],
    recursos: [rec('tintas', 'materiais'), rec('ferramentas', 'ferramentas_equipamentos')],
  }
);
assert.strictEqual(r.score, PESOS.habilidade.cbo_exato + PESOS.recurso.categoria_e_palavra);
assert.ok(r.motivo.includes('Habilidade: pedreiros (CBO 7152-10)'), r.motivo);
assert.ok(r.motivo.includes('Recurso: ferramentas (ferramentas e equipamentos)'), r.motivo);

// --- Match remoto (16 dez 2026): par remoto pontua igual e é sinalizado ---
r = pontuarMatch(
  { habilidades: [{ texto: 'assessoria jurídica', texto_norm: 'assessoria juridica' }], recursos: [] },
  { habilidades: [{ texto: 'assessoria jurídica', texto_norm: 'assessoria juridica', remoto: true }], recursos: [] }
);
assert.ok(r.score > 0);
assert.deepStrictEqual(r.itens_remotos_em_comum, ['assessoria jurídica']);
assert.ok(r.motivo.includes('(à distância)'), r.motivo);
r = pontuarMatch(
  { habilidades: [{ texto: 'pedreiro', texto_norm: 'pedreiro' }], recursos: [] },
  { habilidades: [{ texto: 'pedreiro', texto_norm: 'pedreiro' }], recursos: [] }
);
assert.deepStrictEqual(r.itens_remotos_em_comum, []);
assert.ok(!r.motivo.includes('à distância'), r.motivo);

console.log('Teste match OK: pontuação graduada de habilidades (CBO) e recursos (categoria).');
