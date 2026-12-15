// Rotas LGPD: exportação de dados e exclusão (anonimização) da conta.
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { autenticar } = require('../auth');
const { registrarAuditoria } = require('../audit');

const router = express.Router();

// GET /api/lgpd/me/export — devolve todos os dados do usuário em JSON.
router.get('/me/export', autenticar, async (req, res) => {
  try {
    // Inclui o texto original do bloco único e o endereço estruturado
    // (13 dez 2026); os projetos criados já vão completos via SELECT *
    // abaixo (inclusive o endereço deles). Variantes conforme as
    // migrações aplicadas (42703 = coluna ausente).
    const base = `SELECT id, nome, email, telefone, localizacao_texto, latitude, longitude,
                habilidades, competencias, recursos,`;
    const fim = `idioma, ativo, criado_em, atualizado_em
         FROM usuarios WHERE id = $1`;
    let usuario = null;
    let ultimoErro = null;
    for (const meio of [
      'habilidades_texto, recursos_texto, endereco_texto, bairro, cidade, uf,',
      'habilidades_texto, recursos_texto,',
      'endereco_texto, bairro, cidade, uf,',
      '',
    ]) {
      try {
        usuario = await db.query(`${base} ${meio} ${fim}`, [req.usuarioId]);
        break;
      } catch (e) {
        if (e.code !== '42703') throw e;
        ultimoErro = e;
      }
    }
    if (!usuario) throw ultimoErro;
    if (usuario.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });

    const consentimentos = await db.query(
      'SELECT tipo_consentimento, aceito, data_consentimento, versao_politica FROM consentimentos_lgpd WHERE usuario_id = $1',
      [req.usuarioId]
    );
    const projetos = await db.query('SELECT * FROM projetos WHERE dono_id = $1 ORDER BY criado_em DESC', [req.usuarioId]);
    const participacoes = await db.query(
      `SELECT pa.*, p.titulo AS projeto_titulo FROM participacoes pa
       JOIN projetos p ON p.id = pa.projeto_id WHERE pa.usuario_id = $1 ORDER BY pa.data_solicitacao DESC`,
      [req.usuarioId]
    );
    const mensagens = await db.query(
      `SELECT m.*, p.titulo AS projeto_titulo FROM chat_mensagens m
       JOIN projetos p ON p.id = m.projeto_id
       WHERE m.usuario_id = $1 AND m.data_exclusao IS NULL ORDER BY m.data_envio DESC`,
      [req.usuarioId]
    );
    const conquistas = await db.query(
      `SELECT c.*, p.titulo AS projeto_titulo FROM conquistas c
       JOIN projetos p ON p.id = c.projeto_id
       WHERE c.usuario_registro_id = $1 ORDER BY c.data_registro DESC`,
      [req.usuarioId]
    );
    // Classificações CBO (se a migração db/migration-cbo.sql já rodou).
    let classificacoes = [];
    try {
      const r = await db.query(
        `SELECT id, origem_lista, texto_original, cbo_codigo, cbo_titulo,
                origem_classificacao, confirmado
         FROM classificacoes_cbo WHERE usuario_id = $1 ORDER BY texto_original`,
        [req.usuarioId]
      );
      classificacoes = r.rows;
    } catch (e) { /* migração ainda não aplicada: segue sem classificações */ }

    // Categorias dos meus recursos e classificações dos meus projetos
    // (se a migração db/migration-extracao-match.sql já rodou). Os projetos
    // criados já vão completos em projetos_criados, inclusive imagem_path.
    let categoriasRecursos = [];
    let classificacoesProjetos = [];
    let categoriasProjetos = [];
    try {
      const [cat, cp, catp] = await Promise.all([
        db.query(
          `SELECT texto_original, categoria, origem FROM categorias_recursos
           WHERE usuario_id = $1 ORDER BY texto_original`,
          [req.usuarioId]
        ),
        db.query(
          `SELECT cp.projeto_id, p.titulo AS projeto_titulo, cp.texto_original,
                  cp.cbo_codigo, cp.cbo_titulo, cp.origem_classificacao
           FROM classificacoes_cbo_projeto cp JOIN projetos p ON p.id = cp.projeto_id
           WHERE p.dono_id = $1 ORDER BY cp.projeto_id, cp.texto_original`,
          [req.usuarioId]
        ),
        db.query(
          `SELECT cr.projeto_id, p.titulo AS projeto_titulo, cr.texto_original,
                  cr.categoria, cr.origem
           FROM categorias_recursos cr JOIN projetos p ON p.id = cr.projeto_id
           WHERE p.dono_id = $1 ORDER BY cr.projeto_id, cr.texto_original`,
          [req.usuarioId]
        ),
      ]);
      categoriasRecursos = cat.rows;
      classificacoesProjetos = cp.rows;
      categoriasProjetos = catp.rows;
    } catch (e) { /* migração nova ainda não aplicada */ }

    // Avisos in-app recebidos (se a migração de notificações já rodou).
    let notificacoes = [];
    try {
      const r = await db.query(
        'SELECT tipo, projeto_id, titulo, mensagem, lida, criado_em FROM notificacoes WHERE usuario_id = $1 ORDER BY criado_em DESC',
        [req.usuarioId]
      );
      notificacoes = r.rows;
    } catch (e) { /* migração ainda não aplicada */ }

    await registrarAuditoria({
      tabela: 'usuarios', registroId: req.usuarioId, acao: 'exportacao_dados',
      usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: 'Exportação de dados pessoais (LGPD).',
    });

    return res.json({
      exportado_em: new Date().toISOString(),
      usuario: usuario.rows[0],
      consentimentos: consentimentos.rows,
      projetos_criados: projetos.rows,
      participacoes: participacoes.rows,
      mensagens: mensagens.rows,
      conquistas_registradas: conquistas.rows,
      classificacoes_cbo: classificacoes,
      categorias_recursos: categoriasRecursos,
      classificacoes_cbo_projetos: classificacoesProjetos,
      categorias_recursos_projetos: categoriasProjetos,
      notificacoes,
    });
  } catch (err) {
    console.error('[lgpd export]', err.message);
    return res.status(500).json({ erro: 'Erro ao exportar os dados.' });
  }
});

// DELETE /api/lgpd/me — anonimiza a conta (não apaga registros de auditoria).
router.delete('/me', autenticar, async (req, res) => {
  try {
    // Apaga também o texto original do bloco único e o endereço
    // estruturado (13 dez 2026), conforme as migrações aplicadas.
    const anonimizar = (extras) => db.query(
      `UPDATE usuarios SET
         nome = 'Usuário removido',
         email = 'removido_' || $1 || '@anonimo.local',
         telefone = NULL,
         localizacao_texto = NULL,
         latitude = NULL,
         longitude = NULL,
         habilidades = '{}', competencias = '{}', recursos = '{}',
         habilidades_norm = '{}', competencias_norm = '{}', recursos_norm = '{}',
         ${extras}
         ativo = FALSE,
         atualizado_em = now()
       WHERE id = $1 RETURNING id`,
      [req.usuarioId]
    );
    let r = null;
    let ultimoErro = null;
    for (const extras of [
      'habilidades_texto = NULL, recursos_texto = NULL, endereco_texto = NULL, bairro = NULL, cidade = NULL, uf = NULL,',
      'habilidades_texto = NULL, recursos_texto = NULL,',
      'endereco_texto = NULL, bairro = NULL, cidade = NULL, uf = NULL,',
      '',
    ]) {
      try {
        r = await anonimizar(extras);
        break;
      } catch (e) {
        if (e.code !== '42703') throw e;
        ultimoErro = e;
      }
    }
    if (!r) throw ultimoErro;
    if (r.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado.' });

    // As classificações CBO e as categorias dos recursos são apagadas
    // junto com as habilidades/recursos (se as migrações já rodaram). As
    // classificações dos projetos criados permanecem com os projetos
    // (o dono passa a ser o usuário anonimizado).
    try {
      await db.query('DELETE FROM classificacoes_cbo WHERE usuario_id = $1', [req.usuarioId]);
    } catch (e) { /* migração ainda não aplicada: nada a apagar */ }
    try {
      await db.query('DELETE FROM categorias_recursos WHERE usuario_id = $1', [req.usuarioId]);
    } catch (e) { /* migração nova ainda não aplicada: nada a apagar */ }

    // Mídia do chat enviada pela pessoa: apaga os arquivos do disco e
    // limpa os metadados das linhas (o texto das mensagens segue a
    // anonimização atual; a conversa mostra "mídia removida").
    try {
      const midias = await db.query(
        `SELECT arquivo_path FROM chat_mensagens
         WHERE usuario_id = $1 AND arquivo_path IS NOT NULL`,
        [req.usuarioId]
      );
      const pastaMidia = path.join(__dirname, '..', '..', 'midia-chat');
      for (const m of midias.rows) {
        fs.unlink(path.join(pastaMidia, path.basename(m.arquivo_path)), () => {});
      }
      await db.query(
        `UPDATE chat_mensagens
         SET arquivo_path = NULL, mime = NULL, tamanho_bytes = NULL, duracao_seg = NULL
         WHERE usuario_id = $1 AND arquivo_path IS NOT NULL`,
        [req.usuarioId]
      );
    } catch (e) { /* migração nova ainda não aplicada: nada a apagar */ }

    await registrarAuditoria({
      tabela: 'usuarios', registroId: req.usuarioId, acao: 'exclusao_conta',
      usuarioId: req.usuarioId, ip: req.ip || null,
      detalhes: 'Conta anonimizada a pedido do titular (LGPD).',
    });
    return res.json({ ok: true });
  } catch (err) {
    console.error('[lgpd delete]', err.message);
    return res.status(500).json({ erro: 'Erro ao excluir a conta.' });
  }
});

module.exports = router;
