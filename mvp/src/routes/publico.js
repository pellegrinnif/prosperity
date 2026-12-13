// Rotas públicas da página de rosto (13 dez 2026): dashboard "Panorama
// hoje" e vitrine "Acontecendo no seu bairro", sem login.
//
// PRIVACIDADE: somente leitura agregada. Nenhum SELECT traz nome, e-mail,
// telefone ou id de usuário; a vitrine traz título/descrição do projeto,
// bairro/cidade derivados e o texto da conquista (já público na rota de
// conquistas). Sem ids nos cartões: tocar num cartão leva a criar conta.
const express = require('express');
const db = require('../db');
const { montarPanorama, montarVitrine } = require('../utils/panorama');

const router = express.Router();

// imagem_path pode não existir se a migração não foi aplicada (42703);
// nesse caso a vitrine usa a imagem padrão da tela.
async function consultarComFallback(tentativas) {
  let ultimoErro = null;
  for (const sql of tentativas) {
    try {
      return await db.query(sql);
    } catch (err) {
      if (err.code !== '42703') throw err;
      ultimoErro = err;
    }
  }
  throw ultimoErro;
}

// GET /api/publico/panorama — indicadores reais e honestos do piloto.
router.get('/panorama', async (req, res) => {
  try {
    const contagens = await db.query(`
      SELECT
        (SELECT COUNT(*) FROM projetos WHERE status = 'ativo') AS projetos_ativos,
        (SELECT COUNT(*) FROM projetos
          WHERE status = 'ativo' AND criado_em >= now() - interval '7 days') AS projetos_novos_semana,
        (SELECT COUNT(*) FROM usuarios WHERE ativo) AS pessoas_conectadas,
        (SELECT COUNT(*) FROM usuarios
          WHERE ativo AND criado_em >= now() - interval '7 days') AS pessoas_novas_semana,
        (SELECT COUNT(*) FROM conquistas
          WHERE data_registro >= date_trunc('month', now())) AS conquistas_mes,
        (SELECT COUNT(*) FROM conquistas) AS conquistas_total`);
    // Cidade/UF não são estruturados: derivamos do texto livre de
    // localização de projetos ativos e usuários ativos (escala do piloto).
    const locais = await db.query(`
      SELECT localizacao_texto FROM projetos
        WHERE status = 'ativo' AND localizacao_texto IS NOT NULL
      UNION ALL
      SELECT localizacao_texto FROM usuarios
        WHERE ativo AND localizacao_texto IS NOT NULL`);
    const panorama = montarPanorama(
      contagens.rows[0],
      locais.rows.map((r) => r.localizacao_texto)
    );
    return res.json({ panorama });
  } catch (err) {
    console.error('[publico panorama]', err.message);
    return res.status(500).json({ erro: 'Erro ao carregar o panorama.' });
  }
});

// GET /api/publico/vitrine — propostas e conquistas recentes (máx. 12).
router.get('/vitrine', async (req, res) => {
  try {
    const projetos = await consultarComFallback([
      `SELECT titulo, descricao, localizacao_texto, imagem_path, criado_em
         FROM projetos WHERE status = 'ativo'
         ORDER BY criado_em DESC LIMIT 8`,
      `SELECT titulo, descricao, localizacao_texto, NULL AS imagem_path, criado_em
         FROM projetos WHERE status = 'ativo'
         ORDER BY criado_em DESC LIMIT 8`,
    ]);
    const conquistas = await consultarComFallback([
      `SELECT c.descricao, c.data_registro, p.titulo AS projeto_titulo,
              p.localizacao_texto, p.imagem_path
         FROM conquistas c JOIN projetos p ON p.id = c.projeto_id
         WHERE p.status = 'ativo'
         ORDER BY c.data_registro DESC LIMIT 8`,
      `SELECT c.descricao, c.data_registro, p.titulo AS projeto_titulo,
              p.localizacao_texto, NULL AS imagem_path
         FROM conquistas c JOIN projetos p ON p.id = c.projeto_id
         WHERE p.status = 'ativo'
         ORDER BY c.data_registro DESC LIMIT 8`,
    ]);
    return res.json({ cartoes: montarVitrine(projetos.rows, conquistas.rows, 12) });
  } catch (err) {
    console.error('[publico vitrine]', err.message);
    return res.status(500).json({ erro: 'Erro ao carregar a vitrine.' });
  }
});

module.exports = router;
