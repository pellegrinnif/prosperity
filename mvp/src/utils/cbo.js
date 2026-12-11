// Classificação das habilidades/competências pela CBO (Classificação Brasileira
// de Ocupações, MTE) — primeira versão, para futuras análises de match.
//
// Duas fontes, nesta ordem:
//   1. Mapa curado (síncrono, sem custo): ocupações comuns em projetos
//      comunitários, com códigos CBO REAIS conferidos na CBO 2002.
//      Só entra no mapa o que foi confirmado em fonte que cita a CBO;
//      o resto fica sem código (origem nula) — nunca se inventa um código.
//   2. Gancho opcional para IA gratuita (Google AI Studio / Gemini), via
//      GEMINI_API_KEY: sugere códigos só para os itens sem correspondência
//      no mapa. Sem chave, ou se a chamada falhar, nada quebra: o item
//      fica sem classificação e o cadastro/perfil é salvo normalmente.
//
// O match continua por regra de texto (colunas *_norm). A CBO é guardada
// para análise futura — ver escopo-mvp.md ("Voz nos campos de
// habilidades/recursos e classificação CBO").
const { normalizar } = require('./normalize');

const CODIGO_CBO_RE = /^\d{4}-\d{2}$/;

// [palavra como o usuário escreve, código CBO, título oficial]
// As chaves são normalizadas com normalizar() na carga do módulo, para casar
// com a mesma normalização usada no match (ex.: "costureira" -> "costureiro",
// "bióloga" -> "biologo", "eletricista" -> "eletricisto").
// Fontes de cada código: ver README.md ("Classificação CBO das habilidades").
const MAPA_HUMANO = [
  ['pedreiro', '7152-10', 'Pedreiro'],
  ['pintor', '7166-10', 'Pintor de obras'],
  ['pintora', '7166-10', 'Pintor de obras'],
  ['pintor de obras', '7166-10', 'Pintor de obras'],
  ['pintora de obras', '7166-10', 'Pintor de obras'],
  ['jardineiro', '6220-10', 'Jardineiro'],
  ['cozinheiro', '5132-05', 'Cozinheiro geral'],
  ['cozinheiro geral', '5132-05', 'Cozinheiro geral'],
  ['cozinheira geral', '5132-05', 'Cozinheiro geral'],
  ['auxiliar de cozinha', '5135-05', 'Auxiliar de cozinha'],
  ['eletricista', '7156-10', 'Eletricista de instalações'],
  ['eletricista de instalações', '7156-10', 'Eletricista de instalações'],
  ['encanador', '7241-10', 'Encanador'],
  ['encanadora', '7241-10', 'Encanador'],
  ['encanador predial', '7241-10', 'Encanador'],
  ['costureira', '7632-10', 'Costureiro, em geral'],
  ['carpinteiro', '7155-05', 'Carpinteiro'],
  ['servente de obras', '7170-20', 'Servente de obras'],
  ['biólogo', '2211-05', 'Biólogo'],
  ['nutricionista', '2237-10', 'Nutricionista'],
];

const MAPA_CBO = {};
for (const [chave, codigo, titulo] of MAPA_HUMANO) {
  MAPA_CBO[normalizar(chave)] = { codigo, titulo };
}

// Sugere o CBO de um texto pelo mapa curado.
// Devolve { codigo, titulo, origem: 'mapa' } ou null (sem correspondência segura).
function sugerirCBO(textoOriginal) {
  const norm = normalizar(textoOriginal);
  if (!norm) return null;
  const achado = MAPA_CBO[norm];
  return achado ? { codigo: achado.codigo, titulo: achado.titulo, origem: 'mapa' } : null;
}

// Classifica uma lista de textos (habilidades ou competências).
// Cada item vira { texto_original, texto_norm, cbo_codigo, cbo_titulo, origem_classificacao }.
function classificarItens(itens) {
  if (!Array.isArray(itens)) return [];
  return itens
    .map((t) => String(t).trim())
    .filter(Boolean)
    .map((texto) => {
      const sugestao = sugerirCBO(texto);
      return {
        texto_original: texto,
        texto_norm: normalizar(texto),
        cbo_codigo: sugestao ? sugestao.codigo : null,
        cbo_titulo: sugestao ? sugestao.titulo : null,
        origem_classificacao: sugestao ? 'mapa' : null,
      };
    });
}

// Gancho opcional para IA gratuita (Google AI Studio / Gemini).
// Recebe os textos sem código e devolve [{ item, codigo, titulo }] só com
// códigos no formato 9999-99; qualquer falha (sem chave, rede, resposta
// inválida, timeout de 8s) devolve [] — nunca lança exceção e nunca bloqueia
// o salvamento. A chave vai em GEMINI_API_KEY (ver .env.example).
async function sugerirCBOviaIA(itens) {
  const chave = process.env.GEMINI_API_KEY;
  if (!chave || !Array.isArray(itens) || itens.length === 0) return [];
  const lista = itens.map((t) => String(t).trim()).filter(Boolean);
  if (lista.length === 0) return [];
  try {
    const controle = new AbortController();
    const tempo = setTimeout(() => controle.abort(), 8000);
    const prompt = [
      'Você é um classificador da Classificação Brasileira de Ocupações (CBO 2002, Ministério do Trabalho).',
      'Para cada habilidade/competência da lista abaixo, informe o código CBO (formato 9999-99) e o título oficial da ocupação correspondente.',
      'Responda SOMENTE com um array JSON, sem texto fora dele, no formato: [{"item":"...","codigo":"7152-10","titulo":"Pedreiro"}].',
      'Se não tiver certeza da correspondência, use codigo null e titulo null — nunca invente um código.',
      'Lista: ' + JSON.stringify(lista),
    ].join('\n');
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=' + encodeURIComponent(chave),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: controle.signal,
      }
    );
    clearTimeout(tempo);
    if (!res.ok) return [];
    const dados = await res.json();
    const texto = (dados.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('');
    const inicio = texto.indexOf('[');
    const fim = texto.lastIndexOf(']');
    if (inicio < 0 || fim <= inicio) return [];
    let parsed;
    try {
      parsed = JSON.parse(texto.slice(inicio, fim + 1));
    } catch (e) {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && typeof x.item === 'string')
      .map((x) => ({
        item: x.item,
        codigo: CODIGO_CBO_RE.test(String(x.codigo || '')) ? String(x.codigo) : null,
        titulo: x.codigo && CODIGO_CBO_RE.test(String(x.codigo)) && x.titulo ? String(x.titulo).trim() : null,
      }))
      .filter((x) => x.codigo && x.titulo);
  } catch (e) {
    return [];
  }
}

// Lista as classificações de um usuário (para o perfil e a exportação LGPD).
async function listarClassificacoes(db, usuarioId) {
  const r = await db.query(
    `SELECT id, origem_lista, texto_original, texto_norm, cbo_codigo, cbo_titulo,
            origem_classificacao, confirmado, criado_em, atualizado_em
     FROM classificacoes_cbo WHERE usuario_id = $1 ORDER BY origem_lista, texto_original`,
    [usuarioId]
  );
  return r.rows;
}

// Sincroniza as classificações de um usuário com as listas atuais:
// - insere/atualiza cada item com a sugestão do mapa (correção manual e
//   sugestão de IA anterior são preservadas quando o mapa não sugere nada);
// - remove as linhas de itens que saíram das listas;
// - dispara (sem bloquear) a sugestão por IA para os itens ainda sem código.
// Nunca lança exceção: a classificação não pode quebrar cadastro nem perfil.
async function sincronizarClassificacoes(db, usuarioId, habilidades, competencias) {
  try {
    const listas = [
      ['habilidade', Array.isArray(habilidades) ? habilidades : []],
      ['competencia', Array.isArray(competencias) ? competencias : []],
    ];
    const normasAtuais = { habilidade: new Set(), competencia: new Set() };
    for (const [origemLista, itens] of listas) {
      for (const item of itens) {
        const texto = String(item).trim();
        if (!texto) continue;
        const norm = normalizar(texto);
        normasAtuais[origemLista].add(norm);
        const sugestao = sugerirCBO(texto);
        await db.query(
          `INSERT INTO classificacoes_cbo
             (usuario_id, origem_lista, texto_original, texto_norm, cbo_codigo, cbo_titulo, origem_classificacao)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (usuario_id, origem_lista, texto_norm) DO UPDATE SET
             texto_original = EXCLUDED.texto_original,
             cbo_codigo = CASE
               WHEN classificacoes_cbo.origem_classificacao = 'manual' THEN classificacoes_cbo.cbo_codigo
               WHEN EXCLUDED.cbo_codigo IS NULL THEN classificacoes_cbo.cbo_codigo
               ELSE EXCLUDED.cbo_codigo END,
             cbo_titulo = CASE
               WHEN classificacoes_cbo.origem_classificacao = 'manual' THEN classificacoes_cbo.cbo_titulo
               WHEN EXCLUDED.cbo_titulo IS NULL THEN classificacoes_cbo.cbo_titulo
               ELSE EXCLUDED.cbo_titulo END,
             origem_classificacao = CASE
               WHEN classificacoes_cbo.origem_classificacao = 'manual' THEN 'manual'
               WHEN EXCLUDED.origem_classificacao IS NULL THEN classificacoes_cbo.origem_classificacao
               ELSE EXCLUDED.origem_classificacao END,
             atualizado_em = now()`,
          [
            usuarioId, origemLista, texto, norm,
            sugestao ? sugestao.codigo : null,
            sugestao ? sugestao.titulo : null,
            sugestao ? 'mapa' : null,
          ]
        );
      }
    }
    // Remove itens que saíram das listas.
    for (const origemLista of ['habilidade', 'competencia']) {
      const atuais = [...normasAtuais[origemLista]];
      await db.query(
        `DELETE FROM classificacoes_cbo
         WHERE usuario_id = $1 AND origem_lista = $2 AND NOT (texto_norm = ANY($3::text[]))`,
        [usuarioId, origemLista, atuais]
      );
    }
    // IA em segundo plano, só para os itens ainda sem código.
    sugerirEAtualizarIA(db, usuarioId).catch(() => {});
    return listarClassificacoes(db, usuarioId);
  } catch (e) {
    console.error('[cbo sincronizar]', e.message);
    return [];
  }
}

// Sugere por IA os códigos dos itens ainda sem código e grava o resultado
// (origem 'ia', não confirmado). Só roda quando GEMINI_API_KEY existe.
async function sugerirEAtualizarIA(db, usuarioId) {
  const semCodigo = await db.query(
    `SELECT id, texto_original FROM classificacoes_cbo
     WHERE usuario_id = $1 AND cbo_codigo IS NULL
       AND (origem_classificacao IS NULL OR origem_classificacao = 'ia')`,
    [usuarioId]
  );
  if (semCodigo.rows.length === 0) return;
  const sugestoes = await sugerirCBOviaIA(semCodigo.rows.map((r) => r.texto_original));
  const porItem = new Map(sugestoes.map((s) => [normalizar(s.item), s]));
  for (const linha of semCodigo.rows) {
    const s = porItem.get(normalizar(linha.texto_original));
    if (!s) continue;
    await db.query(
      `UPDATE classificacoes_cbo
       SET cbo_codigo = $1, cbo_titulo = $2, origem_classificacao = 'ia', atualizado_em = now()
       WHERE id = $3 AND cbo_codigo IS NULL AND origem_classificacao <> 'manual'`,
      [s.codigo, s.titulo, linha.id]
    );
  }
}

// Confirmar ou corrigir uma classificação (tela do perfil).
// - { confirmado: true } apenas confirma a sugestão;
// - { cbo_codigo, cbo_titulo } corrige o código (origem vira 'manual');
// - { cbo_codigo: '' } remove o código (fica sem classificação).
// Devolve a linha atualizada ou null (não encontrada / outro usuário).
async function confirmarOuCorrigir(db, usuarioId, classificacaoId, dados) {
  const atual = await db.query(
    'SELECT * FROM classificacoes_cbo WHERE id = $1 AND usuario_id = $2',
    [classificacaoId, usuarioId]
  );
  if (atual.rows.length === 0) return null;
  const linha = atual.rows[0];
  const { cbo_codigo, cbo_titulo, confirmado } = dados || {};
  const codigo = cbo_codigo === undefined ? undefined : String(cbo_codigo || '').trim();
  if (codigo !== undefined && codigo !== '' && !CODIGO_CBO_RE.test(codigo)) {
    throw new Error('Código CBO inválido. Use o formato 9999-99 (ex.: 7152-10).');
  }
  const titulo = cbo_titulo === undefined ? undefined : String(cbo_titulo || '').trim();
  const novoCodigo = codigo === undefined ? linha.cbo_codigo : (codigo === '' ? null : codigo);
  const novoTitulo = titulo === undefined ? linha.cbo_titulo : (titulo === '' ? null : titulo);
  const novaOrigem = codigo === undefined
    ? linha.origem_classificacao
    : (codigo === '' ? null : 'manual');
  const novoConfirmado = confirmado === undefined
    ? (codigo !== undefined && codigo !== '' ? true : linha.confirmado)
    : !!confirmado;
  const r = await db.query(
    `UPDATE classificacoes_cbo
     SET cbo_codigo = $1, cbo_titulo = $2, origem_classificacao = $3,
         confirmado = $4, atualizado_em = now()
     WHERE id = $5 RETURNING *`,
    [novoCodigo, novoTitulo, novaOrigem, novoConfirmado, classificacaoId]
  );
  return r.rows[0];
}

module.exports = {
  MAPA_HUMANO,
  CODIGO_CBO_RE,
  sugerirCBO,
  classificarItens,
  sugerirCBOviaIA,
  listarClassificacoes,
  sincronizarClassificacoes,
  sugerirEAtualizarIA,
  confirmarOuCorrigir,
};
