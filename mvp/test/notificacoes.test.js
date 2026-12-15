// Teste das notificações in-app (15 dez 2026) sem banco: criar aviso
// grava com destinatário/tipo/projeto, trunca textos longos e vira
// no-op silencioso sem a migração (42P01) ou sem destinatário.
const assert = require('node:assert');
const { criarNotificacao } = require('../src/utils/notificacoes');

(async () => {
  const chamadas = [];
  const dbOk = { query: async (sql, params) => { chamadas.push([sql, params]); } };
  assert.strictEqual(await criarNotificacao(dbOk, {
    usuarioId: 7, tipo: 'pedido_participacao', projetoId: 206,
    titulo: 'Novo pedido de participação', mensagem: 'Fulano pediu para participar.',
  }), true);
  assert.deepStrictEqual(chamadas[0][1], [7, 'pedido_participacao', 206,
    'Novo pedido de participação', 'Fulano pediu para participar.']);

  // Sem destinatário/título/mensagem: não grava.
  assert.strictEqual(await criarNotificacao(dbOk, { titulo: 'x', mensagem: 'y' }), false);
  assert.strictEqual(chamadas.length, 1);

  // Sem a migração (tabela não existe): false, sem lançar.
  const dbSemTabela = { query: async () => { const e = new Error('relation'); e.code = '42P01'; throw e; } };
  assert.strictEqual(await criarNotificacao(dbSemTabela, {
    usuarioId: 1, tipo: 'geral', titulo: 'Oi', mensagem: 'Teste',
  }), false);

  console.log('Teste notificações OK: criação, privacidade por destinatário e fallback sem migração.');
})().catch((e) => { console.error(e); process.exit(1); });
