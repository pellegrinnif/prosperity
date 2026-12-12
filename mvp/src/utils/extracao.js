// Extração de itens de texto livre ou ditado por voz (12 dez 2026).
//
// A pessoa escreve ou fala do jeito dela ("eu sei pintar parede e fazer
// alvenaria, também cozinho") e a plataforma propõe os itens separados,
// para ela confirmar ou corrigir antes de salvar (chips na tela). Ninguém
// é obrigado a separar por vírgulas nem um item por linha — mas quem
// preferir continua podendo.
//
// Dois caminhos, nesta ordem:
//   1. IA gratuita opcional (GEMINI_API_KEY): extração estruturada em JSON.
//      Códigos CBO só no formato 9999-99 e marcados como sugestão não
//      confirmada (origem 'ia'); o mapa curado tem preferência quando ele
//      reconhece o item (código confirmado na CBO 2002).
//   2. Fallback determinístico (sem chave ou com falha da IA): separa por
//      vírgulas, ponto e vírgula, quebras de linha e " e " entre itens;
//      remove prefixos comuns da fala ("eu sei", "precisamos de"...);
//      CBO pelo mapa curado; categoria de recurso pelo dicionário.
// O fallback nunca falha: no pior caso devolve o texto como um item só.
const { normalizar } = require('./normalize');
const { sugerirCBO, CODIGO_CBO_RE } = require('./cbo');
const { CATEGORIAS, classificarCategoria } = require('./recursos');
const { iaDisponivel, chamarGeminiArrayJSON } = require('./ia');

const MAX_ITENS = 30;
const MAX_TEXTO_ITEM = 120;

// Prefixos comuns da fala/escrita livre, removidos do começo de cada item
// no fallback (comparação sobre o texto sem acentos e em minúsculas).
const PREFIXOS = [
  'eu sei fazer', 'eu sei', 'sei fazer', 'sei', 'eu faco', 'faco',
  'eu trabalho com', 'trabalho com', 'eu trabalho de', 'trabalho de',
  'eu sou', 'sou', 'eu tenho', 'tenho', 'temos', 'eu posso oferecer',
  'posso oferecer', 'eu posso', 'posso', 'eu ofereco', 'ofereco',
  'precisamos de', 'preciso de', 'precisamos', 'preciso',
  'o projeto precisa de', 'a gente precisa de', 'gente precisa de',
  'queremos', 'quero', 'tambem', 'e tambem', 'alem disso',
];

function semAcentosMinusculas(texto) {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Remove um prefixo comum do começo do item, se houver (uma vez só).
function removerPrefixo(item) {
  const base = semAcentosMinusculas(item).trim();
  for (const prefixo of PREFIXOS) {
    if (base === prefixo) return '';
    if (base.startsWith(prefixo + ' ')) {
      // Corta o prefixo do texto original (mesmo comprimento, pois a
      // remoção de acentos não muda o tamanho das letras restantes).
      return item.trim().slice(prefixo.length).trim().replace(/^[,;:\-–—]\s*/, '');
    }
  }
  return item.trim();
}

// Separa o texto livre em itens candidatos (fallback determinístico).
function separarItens(texto) {
  const bruto = String(texto || '').trim();
  if (!bruto) return [];
  const partes = bruto
    .split(/[\n;,•·]+/)
    .flatMap((parte) => parte.split(/\s+e\s+/i))
    .map((parte) => removerPrefixo(parte.replace(/\.\s*$/, '').trim()))
    .map((parte) => parte.replace(/^(de|do|da|dos|das|um|uma|uns|umas)\s+/i, '').trim())
    .filter(Boolean)
    .map((parte) => parte.slice(0, MAX_TEXTO_ITEM).trim())
    .filter(Boolean);
  // Deduplica pela forma normalizada, mantendo a primeira escrita.
  const vistos = new Set();
  const itens = [];
  for (const parte of partes) {
    const norm = normalizar(parte);
    if (!norm || vistos.has(norm)) continue;
    vistos.add(norm);
    itens.push(parte);
    if (itens.length >= MAX_ITENS) break;
  }
  return itens;
}

// Monta o item de habilidade proposto (com CBO do mapa, quando houver).
function itemHabilidade(texto, sugestaoIA) {
  const doMapa = sugerirCBO(texto);
  if (doMapa) {
    return { texto, cbo_codigo: doMapa.codigo, cbo_titulo: doMapa.titulo, origem: 'mapa' };
  }
  if (sugestaoIA && CODIGO_CBO_RE.test(String(sugestaoIA.cbo_codigo || '')) && sugestaoIA.cbo_titulo) {
    return {
      texto,
      cbo_codigo: String(sugestaoIA.cbo_codigo),
      cbo_titulo: String(sugestaoIA.cbo_titulo).trim(),
      origem: 'ia', // sugestão não confirmada
    };
  }
  return { texto, cbo_codigo: null, cbo_titulo: null, origem: null };
}

// Monta o item de recurso proposto (com categoria do dicionário ou da IA).
function itemRecurso(texto, categoriaIA) {
  const doDicionario = classificarCategoria(texto);
  if (doDicionario.origem) {
    return { texto, categoria: doDicionario.categoria, origem: 'dicionario' };
  }
  if (categoriaIA && CATEGORIAS.includes(categoriaIA) && categoriaIA !== 'outros') {
    return { texto, categoria: categoriaIA, origem: 'ia' };
  }
  return { texto, categoria: 'outros', origem: null };
}

// Extração determinística (sem IA). tipo: 'habilidades' | 'recursos'.
function extrairFallback(texto, tipo) {
  const itens = separarItens(texto);
  return tipo === 'recursos'
    ? itens.map((t) => itemRecurso(t))
    : itens.map((t) => itemHabilidade(t));
}

// Extração via IA. Devolve a lista de itens ou null em qualquer falha.
async function extrairViaIA(texto, tipo) {
  const prompt = tipo === 'recursos'
    ? [
        'Você organiza recursos de projetos comunitários a partir de texto livre ou ditado por voz, em português.',
        'Extraia cada recurso mencionado como um item curto (ex.: "tintas", "caminhonete", "salão da igreja").',
        'Classifique cada item em UMA destas categorias fixas: ' + CATEGORIAS.join(', ') + '.',
        'Responda SOMENTE com um array JSON, sem texto fora dele, no formato: [{"texto":"tintas","categoria":"materiais"}].',
        'Não invente recursos que não foram mencionados. Se o texto não mencionar nenhum recurso, responda [].',
        'Texto: ' + JSON.stringify(String(texto)),
      ].join('\n')
    : [
        'Você organiza habilidades de pessoas a partir de texto livre ou ditado por voz, em português.',
        'Extraia cada habilidade mencionada como um item curto (ex.: "pintor", "fazer alvenaria", "cozinhar").',
        'Para cada item, se corresponder a uma ocupação da Classificação Brasileira de Ocupações (CBO 2002), informe cbo_codigo (formato 9999-99) e cbo_titulo; se não tiver certeza, use null nos dois — nunca invente um código.',
        'Responda SOMENTE com um array JSON, sem texto fora dele, no formato: [{"texto":"pedreiro","cbo_codigo":"7152-10","cbo_titulo":"Pedreiro"}].',
        'Não invente habilidades que não foram mencionadas. Se o texto não mencionar nenhuma habilidade, responda [].',
        'Texto: ' + JSON.stringify(String(texto)),
      ].join('\n');
  const parsed = await chamarGeminiArrayJSON(prompt);
  if (!parsed) return null;
  const vistos = new Set();
  const itens = [];
  for (const x of parsed) {
    if (!x || typeof x.texto !== 'string') continue;
    const textoItem = x.texto.trim().slice(0, MAX_TEXTO_ITEM).trim();
    if (!textoItem) continue;
    const norm = normalizar(textoItem);
    if (!norm || vistos.has(norm)) continue;
    vistos.add(norm);
    itens.push(tipo === 'recursos' ? itemRecurso(textoItem, x.categoria) : itemHabilidade(textoItem, x));
    if (itens.length >= MAX_ITENS) break;
  }
  return itens;
}

// Ponto de entrada: tenta a IA (se permitida e houver chave) e cai para o
// fallback determinístico em qualquer falha — inclusive IA devolvendo
// lista vazia para um texto que claramente tem conteúdo separável.
// Devolve { itens, fonte: 'ia' | 'fallback' }.
async function extrairItens(texto, tipo, { permitirIA = true } = {}) {
  const tipoValido = tipo === 'recursos' ? 'recursos' : 'habilidades';
  if (permitirIA && iaDisponivel()) {
    const viaIA = await extrairViaIA(texto, tipoValido).catch(() => null);
    if (viaIA && viaIA.length > 0) return { itens: viaIA, fonte: 'ia' };
  }
  return { itens: extrairFallback(texto, tipoValido), fonte: 'fallback' };
}

module.exports = {
  separarItens,
  extrairFallback,
  extrairViaIA,
  extrairItens,
};
