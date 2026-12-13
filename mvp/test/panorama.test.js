// Testes da página de rosto pública: derivação de cidade/UF do texto
// livre, montagem do panorama e da vitrine (sem dado pessoal).
const assert = require('assert');
const { parseLocalizacao, localDeRegistro, montarPanorama, montarVitrine } = require('../src/utils/panorama');

// --- parseLocalizacao ---
assert.deepStrictEqual(parseLocalizacao('Centro, São José do Rio Preto'),
  { bairro: 'Centro', cidade: 'São José do Rio Preto', uf: null });
assert.deepStrictEqual(parseLocalizacao('São José do Rio Preto'),
  { bairro: null, cidade: 'São José do Rio Preto', uf: null });
assert.deepStrictEqual(parseLocalizacao('Jardim Alto, São José do Rio Preto/SP'),
  { bairro: 'Jardim Alto', cidade: 'São José do Rio Preto', uf: 'SP' });
assert.deepStrictEqual(parseLocalizacao('Rio Preto - SP'),
  { bairro: null, cidade: 'Rio Preto', uf: 'SP' });
assert.deepStrictEqual(parseLocalizacao('Campinas, SP'),
  { bairro: null, cidade: 'Campinas', uf: 'SP' });
// Sigla desconhecida no fim não vira UF (não inventar estado).
assert.strictEqual(parseLocalizacao('Vila Nova, XX').uf, null);
assert.deepStrictEqual(parseLocalizacao(''), { bairro: null, cidade: null, uf: null });
assert.deepStrictEqual(parseLocalizacao(null), { bairro: null, cidade: null, uf: null });

// --- montarPanorama: contagens do seed (3 usuários, 3 projetos, 1 cidade) ---
const panorama = montarPanorama(
  { projetos_ativos: '3', projetos_novos_semana: '3', pessoas_conectadas: '3',
    pessoas_novas_semana: '3', conquistas_mes: '1', conquistas_total: '1' },
  ['Centro, São José do Rio Preto', 'São José do Rio Preto',
   'São José do Rio Preto', 'São José do Rio Preto']
);
assert.deepStrictEqual(panorama, {
  projetos_ativos: 3, projetos_novos_semana: 3, pessoas_conectadas: 3,
  pessoas_novas_semana: 3, cidades: 1, estados: 0,
  conquistas_mes: 1, conquistas_total: 1,
});

// Cidades/estados distintos; mesma cidade em UF diferente conta separado.
const p2 = montarPanorama({}, [
  'Centro, São José do Rio Preto/SP', 'Campinas/SP', 'Campinas - RJ', null, '',
]);
assert.strictEqual(p2.cidades, 3);
assert.strictEqual(p2.estados, 2);

// Banco vazio não quebra: tudo zero.
assert.deepStrictEqual(montarPanorama({}, []), {
  projetos_ativos: 0, projetos_novos_semana: 0, pessoas_conectadas: 0,
  pessoas_novas_semana: 0, cidades: 0, estados: 0,
  conquistas_mes: 0, conquistas_total: 0,
});

// --- montarVitrine: intercala por data, sem ids nem nomes ---
const cartoes = montarVitrine(
  [{ titulo: 'horta comunitária', descricao: 'Cultivo de verduras',
     localizacao_texto: 'São José do Rio Preto', imagem_path: null,
     criado_em: '2026-12-10T10:00:00Z', id: 205, dono_nome: 'Ana Souza' }],
  [{ projeto_titulo: 'revitalizar a cidade', descricao: 'Praça limpa no mutirão',
     localizacao_texto: 'Centro, São José do Rio Preto/SP',
     imagem_path: '/uploads/x.jpg', data_registro: '2026-12-12T10:00:00Z',
     usuario_registro_id: 1 }]
);
assert.strictEqual(cartoes.length, 2);
assert.strictEqual(cartoes[0].tipo, 'conquista'); // mais recente primeiro
assert.strictEqual(cartoes[0].local, 'Centro · São José do Rio Preto · SP');
assert.strictEqual(cartoes[1].tipo, 'proposta');
assert.strictEqual(cartoes[1].imagem, null);
const json = JSON.stringify(cartoes);
for (const proibido of ['Ana Souza', 'dono', 'usuario', '"id"']) {
  assert.ok(!json.includes(proibido), 'vitrine não pode expor: ' + proibido);
}

// Limite de cartões e banco vazio.
assert.deepStrictEqual(montarVitrine([], []), []);
const muitos = Array.from({ length: 20 }, (_, i) => ({
  titulo: 'p' + i, descricao: '', localizacao_texto: null,
  imagem_path: null, criado_em: '2026-12-01T00:00:00Z',
}));
assert.strictEqual(montarVitrine(muitos, [], 12).length, 12);

// --- Endereço estruturado (13 dez 2026): cidade/UF/bairro têm
// preferência; texto livre é a reserva dos cadastros antigos ---
assert.deepStrictEqual(
  localDeRegistro({ localizacao_texto: 'Centro, Rio Preto', bairro: 'Jardim Alto',
    cidade: 'São José do Rio Preto', uf: 'SP' }),
  { bairro: 'Jardim Alto', cidade: 'São José do Rio Preto', uf: 'SP' });
assert.deepStrictEqual(
  localDeRegistro({ localizacao_texto: 'Centro, Campinas/SP', bairro: null,
    cidade: null, uf: null }),
  { bairro: 'Centro', cidade: 'Campinas', uf: 'SP' });
// UF estruturada inválida não conta como estado.
assert.strictEqual(localDeRegistro({ cidade: 'X', uf: 'XX' }).uf, null);

const p3 = montarPanorama({}, [
  { localizacao_texto: null, cidade: 'São José do Rio Preto', uf: 'SP' },
  { localizacao_texto: 'Centro, São José do Rio Preto/SP', cidade: null, uf: null },
  { localizacao_texto: null, cidade: 'Campinas', uf: 'SP' },
  'Mirassol/SP',
]);
assert.strictEqual(p3.cidades, 3); // Rio Preto (estruturado+texto = 1), Campinas, Mirassol
assert.strictEqual(p3.estados, 1);

const cartoesEstruturados = montarVitrine(
  [{ titulo: 'horta', descricao: '', localizacao_texto: 'texto antigo',
     bairro: 'Jardim Alto', cidade: 'São José do Rio Preto', uf: 'SP',
     imagem_path: null, criado_em: '2026-12-13T10:00:00Z',
     endereco_texto: 'Rua Secreta, 123' }],
  []
);
assert.strictEqual(cartoesEstruturados[0].local, 'Jardim Alto · São José do Rio Preto · SP');
assert.ok(!JSON.stringify(cartoesEstruturados).includes('Rua Secreta'),
  'vitrine nunca expõe o endereço exato');

console.log('panorama.test.js: OK');
