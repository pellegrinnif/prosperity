// Categorias de recursos (12 dez 2026) — taxonomia fixa para o match
// graduado: cada item de recurso (do usuário ou do projeto) recebe uma
// categoria, e o match pontua categoria + palavra em comum acima de
// palavra sozinha, e palavra sozinha acima de só a categoria.
//
// Classificação, nesta ordem:
//   1. Dicionário de palavras-chave em pt-BR (síncrono, sem custo);
//   2. IA gratuita opcional (GEMINI_API_KEY), em segundo plano, só para
//      itens que caíram em 'outros' — mesmo padrão do utils/cbo.js:
//      sem chave ou com falha, nada quebra.
// As categorias ficam na tabela categorias_recursos
// (db/migration-extracao-match.sql), uma linha por item, do usuário OU
// do projeto.
const { normalizar } = require('./normalize');
const { chamarGeminiArrayJSON } = require('./ia');

const CATEGORIAS = [
  'materiais',
  'ferramentas_equipamentos',
  'espaco',
  'transporte',
  'financeiro',
  'humano_tempo',
  'juridico_legal',
  'divulgacao_comunicacao',
  'outros',
];

const ROTULOS_CATEGORIA = {
  materiais: 'Materiais',
  ferramentas_equipamentos: 'Ferramentas e equipamentos',
  espaco: 'Espaço',
  transporte: 'Transporte',
  financeiro: 'Financeiro',
  humano_tempo: 'Pessoas e tempo',
  juridico_legal: 'Jurídico e legal',
  divulgacao_comunicacao: 'Divulgação e comunicação',
  outros: 'Outros',
};

// Dicionário de palavras-chave por categoria (formas como as pessoas
// escrevem/falam; a comparação é feita sobre o texto normalizado, sem
// acentos, e aceita a palavra no singular ou no plural). A ordem importa:
// categorias mais específicas primeiro (ex.: "ferramentas de jardinagem"
// é ferramenta, não material; "carro de som" é divulgação, não transporte).
const DICIONARIO = [
  ['divulgacao_comunicacao', [
    'carro de som', 'divulgacao', 'divulgar', 'panfleto', 'cartaz', 'banner',
    'faixa', 'redes sociais', 'instagram', 'facebook', 'whatsapp', 'site',
    'fotografia', 'foto', 'video', 'filmagem', 'design', 'arte grafica',
    'grafica', 'impressao', 'imprimir', 'som', 'microfone', 'caixa de som',
    'megafone', 'jornal', 'radio', 'comunicacao', 'midia', 'convite',
  ]],
  ['juridico_legal', [
    'juridico', 'advogado', 'advocacia', 'legal', 'documentacao', 'documento',
    'contrato', 'alvara', 'licenca', 'autorizacao', 'cartorio', 'registro',
    'estatuto', 'contabilidade', 'contador', 'nota fiscal', 'imposto',
    'assessoria juridica', 'parecer',
  ]],
  ['financeiro', [
    'dinheiro', 'financeiro', 'verba', 'doacao em dinheiro', 'patrocinio',
    'patrocinador', 'financiamento', 'emprestimo', 'credito', 'pix',
    'vaquinha', 'arrecadacao', 'fundo', 'capital', 'custeio', 'pagamento',
    'recurso financeiro', 'recursos financeiros', 'investimento',
  ]],
  ['transporte', [
    'transporte', 'carro', 'caminhonete', 'caminhao', 'van', 'onibus',
    'micro-onibus', 'moto', 'motocicleta', 'bicicleta', 'carreta', 'frete',
    'carona', 'combustivel', 'gasolina', 'diesel', 'entrega', 'mudanca',
    'veiculo', 'trator',
  ]],
  ['espaco', [
    'espaco', 'salao', 'sala', 'galpao', 'terreno', 'lote', 'quadra',
    'auditorio', 'igreja', 'escola', 'sede', 'armazem', 'deposito', 'local',
    'predio', 'casa', 'quintal', 'praca', 'area', 'barracão', 'barracao',
    'cozinha comunitaria', 'centro comunitario',
  ]],
  ['humano_tempo', [
    'voluntario', 'voluntarios', 'tempo', 'mao de obra', 'ajudante',
    'ajudantes', 'pessoas', 'equipe', 'mutirao', 'disponibilidade',
    'horas', 'acompanhamento', 'mentoria', 'cuidador', 'monitor',
    'monitores', 'apoio', 'braco', 'gente',
  ]],
  ['ferramentas_equipamentos', [
    'ferramenta', 'ferramentas', 'equipamento', 'equipamentos', 'furadeira',
    'parafusadeira', 'serra', 'martelo', 'chave de fenda', 'alicate',
    'escada', 'andaime', 'betoneira', 'compressor', 'gerador', 'roçadeira',
    'rocadeira', 'motosserra', 'enxada', 'pa', 'carrinho de mao', 'carriola',
    'pincel', 'pinceis', 'rolo de pintura', 'panela', 'panelas', 'fogao',
    'geladeira', 'freezer', 'mesa', 'mesas', 'cadeira', 'cadeiras', 'tenda',
    'computador', 'notebook', 'impressora', 'projetor', 'datashow',
    'maquina de costura', 'utensilio', 'utensilios', 'balde', 'mangueira',
    'extensao', 'furadeira de impacto', 'lixadeira', 'esmerilhadeira',
  ]],
  ['materiais', [
    'material', 'materiais', 'tinta', 'tintas', 'cimento', 'areia', 'brita',
    'madeira', 'caibro', 'caibros', 'tijolo', 'tijolos', 'bloco', 'blocos',
    'telha', 'telhas', 'prego', 'pregos', 'parafuso', 'parafusos', 'cola',
    'massa corrida', 'argamassa', 'ferro', 'aco', 'cano', 'canos', 'fio',
    'fios', 'cabo', 'cabos', 'lampada', 'lampadas', 'semente', 'sementes',
    'muda', 'mudas', 'adubo', 'terra', 'substrato', 'ingrediente',
    'ingredientes', 'alimento', 'alimentos', 'comida', 'cesta basica',
    'roupa', 'roupas', 'tecido', 'tecidos', 'linha', 'papel', 'papelao',
    'plastico', 'vidro', 'tinta spray', 'verniz', 'solvente', 'lixa',
    'cimento cola', 'rejunte', 'piso', 'azulejo', 'porta', 'janela',
  ]],
];

// Pré-normaliza as palavras-chave uma única vez.
const DICIONARIO_NORM = DICIONARIO.map(([categoria, palavras]) => [
  categoria,
  palavras.map((p) => normalizar(p)).filter(Boolean),
]);

// Uma palavra-chave casa se aparece como palavra inteira (ou expressão)
// dentro do texto normalizado, aceitando plural simples no fim.
function contemPalavraChave(textoNorm, palavraChave) {
  const variantes = [palavraChave];
  // A normalização troca o "a" final de palavra única por "o" ("casa" ->
  // "caso"), mas dentro de uma frase a palavra fica "casa". Aceita as duas.
  if (!palavraChave.includes(' ') && palavraChave.endsWith('o')) {
    variantes.push(palavraChave.slice(0, -1) + 'a');
  }
  return variantes.some((variante) => {
    const escapada = variante.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|\\s)' + escapada + 's?(\\s|$)').test(textoNorm);
  });
}

// Classifica um item de recurso pelo dicionário.
// Devolve { categoria, origem: 'dicionario' } ou { categoria: 'outros', origem: null }.
function classificarCategoria(textoOriginal) {
  const norm = normalizar(textoOriginal);
  if (!norm) return { categoria: 'outros', origem: null };
  for (const [categoria, palavras] of DICIONARIO_NORM) {
    for (const palavra of palavras) {
      if (contemPalavraChave(norm, palavra)) {
        return { categoria, origem: 'dicionario' };
      }
    }
  }
  return { categoria: 'outros', origem: null };
}

// Gancho opcional de IA: classifica itens que o dicionário não resolveu.
// Devolve [{ item, categoria }] só com categorias da taxonomia fixa;
// qualquer falha devolve [] (nunca lança, nunca bloqueia).
async function classificarCategoriasViaIA(itens) {
  if (!Array.isArray(itens) || itens.length === 0) return [];
  const lista = itens.map((t) => String(t).trim()).filter(Boolean);
  if (lista.length === 0) return [];
  const prompt = [
    'Você classifica recursos de projetos comunitários em UMA destas categorias fixas:',
    CATEGORIAS.join(', ') + '.',
    'Para cada item da lista, escolha a categoria mais adequada. Se nenhuma servir, use "outros".',
    'Responda SOMENTE com um array JSON, sem texto fora dele, no formato: [{"item":"...","categoria":"materiais"}].',
    'Lista: ' + JSON.stringify(lista),
  ].join('\n');
  const parsed = await chamarGeminiArrayJSON(prompt);
  if (!parsed) return [];
  return parsed
    .filter((x) => x && typeof x.item === 'string' && CATEGORIAS.includes(x.categoria))
    .map((x) => ({ item: x.item, categoria: x.categoria }));
}

// Sincroniza as categorias dos recursos de um usuário OU de um projeto
// com a lista atual de itens. `dono` é { usuarioId } ou { projetoId }.
// - insere/atualiza cada item com a categoria do dicionário (categoria
//   manual ou de IA anterior é preservada quando o dicionário não resolve);
// - remove itens que saíram da lista;
// - dispara (sem bloquear) a IA para os itens em 'outros'.
// Nunca lança exceção.
async function sincronizarCategorias(db, dono, recursos) {
  const coluna = dono && dono.projetoId ? 'projeto_id' : 'usuario_id';
  const donoId = dono && dono.projetoId ? dono.projetoId : dono && dono.usuarioId;
  if (!donoId) return [];
  try {
    const itens = [];
    const normasVistas = new Set();
    for (const item of Array.isArray(recursos) ? recursos : []) {
      const texto = String(item && typeof item === 'object' ? (item.texto || '') : item).trim();
      if (!texto) continue;
      const norm = normalizar(texto);
      if (!norm || normasVistas.has(norm)) continue;
      normasVistas.add(norm);
      // Match remoto (16 dez 2026): só itens do projeto podem ser remotos.
      itens.push({ texto, norm, remoto: coluna === 'projeto_id' && !!(item && typeof item === 'object' && item.remoto) });
    }
    for (const { texto, norm, remoto } of itens) {
      const { categoria, origem } = classificarCategoria(texto);
      const conflito = `
         ON CONFLICT (${coluna}, texto_norm) DO UPDATE SET
           texto_original = EXCLUDED.texto_original,
           categoria = CASE
             WHEN categorias_recursos.origem = 'manual' THEN categorias_recursos.categoria
             WHEN EXCLUDED.origem IS NULL THEN categorias_recursos.categoria
             ELSE EXCLUDED.categoria END,
           origem = CASE
             WHEN categorias_recursos.origem = 'manual' THEN 'manual'
             WHEN EXCLUDED.origem IS NULL THEN categorias_recursos.origem
             ELSE EXCLUDED.origem END,
           atualizado_em = now()`;
      try {
        await db.query(
          `INSERT INTO categorias_recursos (${coluna}, texto_original, texto_norm, categoria, origem, remoto)
           VALUES ($1,$2,$3,$4,$5,$6)` + conflito.replace(
             'texto_original = EXCLUDED.texto_original,',
             'texto_original = EXCLUDED.texto_original, remoto = EXCLUDED.remoto,'),
          [donoId, texto, norm, categoria, origem, remoto]
        );
      } catch (e) {
        if (e.code !== '42703') throw e;
        await db.query(
          `INSERT INTO categorias_recursos (${coluna}, texto_original, texto_norm, categoria, origem)
           VALUES ($1,$2,$3,$4,$5)` + conflito,
          [donoId, texto, norm, categoria, origem]
        );
      }
    }
    await db.query(
      `DELETE FROM categorias_recursos
       WHERE ${coluna} = $1 AND NOT (texto_norm = ANY($2::text[]))`,
      [donoId, [...normasVistas]]
    );
    sugerirCategoriasIA(db, coluna, donoId).catch(() => {});
    return listarCategorias(db, dono);
  } catch (e) {
    console.error('[categorias sincronizar]', e.message);
    return [];
  }
}

async function listarCategorias(db, dono) {
  const coluna = dono && dono.projetoId ? 'projeto_id' : 'usuario_id';
  const donoId = dono && dono.projetoId ? dono.projetoId : dono && dono.usuarioId;
  try {
    const r = await db.query(
      `SELECT id, usuario_id, projeto_id, texto_original, texto_norm, categoria, origem, remoto,
              criado_em, atualizado_em
       FROM categorias_recursos WHERE ${coluna} = $1 ORDER BY texto_original`,
      [donoId]
    );
    return r.rows;
  } catch (e) {
    if (e.code !== '42703') throw e;
    const r = await db.query(
      `SELECT id, usuario_id, projeto_id, texto_original, texto_norm, categoria, origem,
              criado_em, atualizado_em
       FROM categorias_recursos WHERE ${coluna} = $1 ORDER BY texto_original`,
      [donoId]
    );
    return r.rows;
  }
}

// IA em segundo plano para itens em 'outros' (origem 'ia').
async function sugerirCategoriasIA(db, coluna, donoId) {
  const pendentes = await db.query(
    `SELECT id, texto_original FROM categorias_recursos
     WHERE ${coluna} = $1 AND categoria = 'outros'
       AND (origem IS NULL OR origem = 'ia')`,
    [donoId]
  );
  if (pendentes.rows.length === 0) return;
  const sugestoes = await classificarCategoriasViaIA(pendentes.rows.map((r) => r.texto_original));
  const porItem = new Map(sugestoes.map((s) => [normalizar(s.item), s.categoria]));
  for (const linha of pendentes.rows) {
    const categoria = porItem.get(normalizar(linha.texto_original));
    if (!categoria || categoria === 'outros') continue;
    await db.query(
      `UPDATE categorias_recursos
       SET categoria = $1, origem = 'ia', atualizado_em = now()
       WHERE id = $2 AND categoria = 'outros' AND origem IS DISTINCT FROM 'manual'`,
      [categoria, linha.id]
    );
  }
}

module.exports = {
  CATEGORIAS,
  ROTULOS_CATEGORIA,
  classificarCategoria,
  classificarCategoriasViaIA,
  sincronizarCategorias,
  listarCategorias,
};
