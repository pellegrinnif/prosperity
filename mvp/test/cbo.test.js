// Teste do mapa curado de CBO (sem banco, sem rede).
// Rode com: node test/cbo.test.js
const assert = require('node:assert');
const { sugerirCBO, classificarItens } = require('../src/utils/cbo');

function codigoDe(texto) {
  const s = sugerirCBO(texto);
  return s ? s.codigo : null;
}

// Códigos confirmados na CBO 2002 (fontes no README.md).
assert.strictEqual(codigoDe('pedreiro'), '7152-10');
assert.strictEqual(codigoDe('Pedreiro'), '7152-10');
assert.strictEqual(codigoDe('pintor'), '7166-10');
assert.strictEqual(codigoDe('pintora'), '7166-10');
assert.strictEqual(codigoDe('pintora de obras'), '7166-10');
assert.strictEqual(codigoDe('jardineira'), '6220-10');
assert.strictEqual(codigoDe('cozinheira'), '5132-05');
assert.strictEqual(codigoDe('cozinheiro geral'), '5132-05');
assert.strictEqual(codigoDe('auxiliar de cozinha'), '5135-05');
assert.strictEqual(codigoDe('eletricista'), '7156-10');
assert.strictEqual(codigoDe('encanador'), '7241-10');
assert.strictEqual(codigoDe('encanadora'), '7241-10');
assert.strictEqual(codigoDe('costureira'), '7632-10');
assert.strictEqual(codigoDe('costureiro'), '7632-10');
assert.strictEqual(codigoDe('carpinteiro'), '7155-05');
assert.strictEqual(codigoDe('servente de obras'), '7170-20');
assert.strictEqual(codigoDe('bióloga'), '2211-05');
assert.strictEqual(codigoDe('nutricionista'), '2237-10');

// Artes, cultura e eventos (ampliado em 13 dez 2026; fontes no README.md).
assert.strictEqual(codigoDe('cantor'), '2627-05');
assert.strictEqual(codigoDe('cantores'), '2627-05');
assert.strictEqual(codigoDe('cantora'), '2627-05');
assert.strictEqual(codigoDe('ator'), '2625-05');
assert.strictEqual(codigoDe('atores'), '2625-05');
assert.strictEqual(codigoDe('atriz'), '2625-05');
assert.strictEqual(codigoDe('dançarino'), '3761-10');
assert.strictEqual(codigoDe('dançarinos'), '3761-10');
assert.strictEqual(codigoDe('bailarina'), '2628-10');
assert.strictEqual(codigoDe('músico'), '2627-10');
assert.strictEqual(codigoDe('instrumentista'), '2627-10');
assert.strictEqual(codigoDe('cenotécnico'), '3742-05');
assert.strictEqual(codigoDe('montador de palco'), '3742-05');
assert.strictEqual(codigoDe('técnico de som'), '3741-05');
assert.strictEqual(codigoDe('operador de áudio'), '3741-05');
assert.strictEqual(codigoDe('recreadora'), '3714-10');
assert.strictEqual(codigoDe('professor de dança'), '2628-30'); // mais específico que "dança"

// Outras ocupações comunitárias (13 dez 2026).
assert.strictEqual(codigoDe('auxiliar de serviços gerais'), '5143-25');
assert.strictEqual(codigoDe('faxineira'), '5143-20');
assert.strictEqual(codigoDe('marceneiro'), '7711-05');
assert.strictEqual(codigoDe('serralheiro'), '7244-40');
assert.strictEqual(codigoDe('mecânico'), '9144-05');
assert.strictEqual(codigoDe('motorista'), '7823-05');
assert.strictEqual(codigoDe('cuidadora de idosos'), '5162-10');
assert.strictEqual(codigoDe('agente comunitário de saúde'), '5151-05');
assert.strictEqual(codigoDe('barbeiro'), '5161-05');
assert.strictEqual(codigoDe('cabeleireira'), '5161-10');
assert.strictEqual(codigoDe('manicure'), '5161-20');
assert.strictEqual(codigoDe('confeiteiro'), '8483-10');
assert.strictEqual(codigoDe('padeiro'), '8483-05');
assert.strictEqual(codigoDe('garçom'), '5134-05');
assert.strictEqual(codigoDe('garçonete'), '5134-05');
assert.strictEqual(codigoDe('vigilante'), '5173-30');
assert.strictEqual(codigoDe('porteiro'), '5174-10');
assert.strictEqual(codigoDe('vigia'), '5174-20');
assert.strictEqual(codigoDe('zeladora'), '5141-20');

// Sinônimos e formas de ação inequívocas (13 dez 2026): a pessoa descreve
// o que sabe fazer, não o título da ocupação.
assert.strictEqual(codigoDe('canto'), '2627-05');
assert.strictEqual(codigoDe('cantar'), '2627-05');
assert.strictEqual(codigoDe('atuação'), '2625-05');
assert.strictEqual(codigoDe('atuação como ator'), '2625-05');
assert.strictEqual(codigoDe('dança'), '3761-10');
assert.strictEqual(codigoDe('execução musical'), '2627-10');
assert.strictEqual(codigoDe('tocar instrumento'), '2627-10');
assert.strictEqual(codigoDe('montagem de palco'), '3742-05');
assert.strictEqual(codigoDe('infraestrutura de som'), '3741-05');
assert.strictEqual(codigoDe('serviços gerais'), '5143-25');
assert.strictEqual(codigoDe('alvenaria'), '7152-10');
assert.strictEqual(codigoDe('pintar parede'), '7166-10');
assert.strictEqual(codigoDe('pintura de parede'), '7166-10');
assert.strictEqual(codigoDe('jardinagem'), '6220-10');
assert.strictEqual(codigoDe('cozinhar'), '5132-05');
assert.strictEqual(codigoDe('costurar'), '7632-10');
assert.strictEqual(codigoDe('encanamento'), '7241-10');

// Correspondência por contenção: ocupação dentro da frase, palavra inteira.
assert.strictEqual(codigoDe('vamos precisar também de montadores de palco'), '3742-05');
assert.strictEqual(codigoDe('infraestrutura de som em montagem de backstage para som'), '3741-05');
assert.strictEqual(codigoDe('realização de serviços gerais'), '5143-25');
assert.strictEqual(codigoDe('fazer alvenaria'), '7152-10');
assert.strictEqual(codigoDe('preciso de um pedreiro'), '7152-10');
assert.strictEqual(codigoDe('fator humano'), null); // "ator" dentro de outra palavra não casa

// Sem correspondência segura: ficam sem código (nunca se inventa um).
assert.strictEqual(codigoDe('professor'), null); // CBO não tem um código genérico: varia por nível/área
assert.strictEqual(codigoDe('pintura'), null); // sozinha pode ser arte; "pintura de parede" classifica
assert.strictEqual(codigoDe('culinária'), null);
assert.strictEqual(codigoDe('artesão'), null); // CBO separa por material, sem código genérico
assert.strictEqual(codigoDe('animador cultural'), null); // dois códigos possíveis (3763-05/3763-10)
assert.strictEqual(codigoDe('bordado'), null);
assert.strictEqual(codigoDe(''), null);
assert.strictEqual(codigoDe(null), null);

// classificarItens: mantém o texto original e marca a origem.
const lista = classificarItens(['pedreiro', 'professor', '  pintora  ']);
assert.deepStrictEqual(lista[0], {
  texto_original: 'pedreiro',
  texto_norm: 'pedreiro',
  cbo_codigo: '7152-10',
  cbo_titulo: 'Pedreiro',
  origem_classificacao: 'mapa',
});
assert.strictEqual(lista[1].cbo_codigo, null);
assert.strictEqual(lista[1].origem_classificacao, null);
assert.strictEqual(lista[2].texto_original, 'pintora');
assert.strictEqual(lista[2].cbo_codigo, '7166-10');

console.log('Teste CBO OK: mapa curado e itens sem correspondência.');
