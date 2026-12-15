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
// Os mais longos vêm primeiro; a remoção se repete, então combinações
// como "e também sei instalar" perdem os dois prefixos ("instalar").
const PREFIXOS = [
  'e tambem sei', 'eu tambem sei', 'tambem sei', 'eu sei fazer', 'eu sei',
  'sei fazer', 'sei', 'eu tambem consigo', 'tambem consigo', 'eu consigo',
  'consigo', 'eu faco', 'faco',
  'eu trabalho com', 'trabalho com', 'eu trabalho de', 'trabalho de',
  'eu sou', 'sou', 'eu tenho', 'tenho', 'temos', 'eu posso oferecer',
  'posso oferecer', 'eu posso', 'posso', 'eu ofereco', 'ofereco',
  'precisamos de', 'preciso de', 'precisamos', 'preciso',
  'o projeto precisa de', 'a gente precisa de', 'gente precisa de',
  'vamos precisar tambem de', 'vamos precisar de', 'precisaremos de',
  'alem das habilidades ja informadas', 'alem das habilidades ja mencionadas',
  'queremos', 'quero', 'e tambem', 'tambem', 'alem disso',
];

function semAcentosMinusculas(texto) {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Remove os prefixos comuns do começo do item, repetindo até não haver
// mais nenhum (no máximo algumas vezes, por segurança): "e também sei
// instalar" vira "instalar", nunca "sei instalar".
function removerPrefixo(item) {
  let atual = item.trim();
  for (let vez = 0; vez < 4 && atual; vez++) {
    const base = semAcentosMinusculas(atual).trim();
    const prefixo = PREFIXOS.find((p) => base === p || base.startsWith(p + ' '));
    if (!prefixo) break;
    if (base === prefixo) return '';
    // Corta o prefixo do texto original (mesmo comprimento, pois a
    // remoção de acentos não muda o tamanho das letras restantes).
    atual = atual.slice(prefixo.length).trim().replace(/^[,;:\-–—]\s*/, '');
  }
  return atual;
}

// Separa o texto livre em itens candidatos (fallback determinístico).
function separarItens(texto) {
  // Frases de contexto que não são habilidade nem recurso ("além das
  // habilidades já informadas, vamos precisar também de...") saem antes da
  // separação, para não virarem item nem grudar no item anterior (caso
  // real de 13 dez 2026). Só a frase feita sai; o resto do texto fica.
  const bruto = String(texto || '')
    .replace(/al[ée]m das? (habilidades|compet[êe]ncias|recursos) j[áa] (informad[ao]s|mencionad[ao]s|citad[ao]s)/gi, ' ')
    .trim();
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

// Limpeza final do rótulo do item (15 dez 2026): os chips vinham
// verbosos ("realização de serviços gerais Além das habilidades já
// informadas", "vamos precisar também de montadores de palco",
// "infraestrutura de som em montagem de backstage para som"). Vale
// para os dois caminhos (IA e fallback), como rede de segurança.
const PREFIXOS_VERBOSOS = [
  'realizacao de', 'atuação como', 'atuacao como', 'execucao de',
  'prestacao de', 'fornecimento de', 'vamos precisar tambem de',
  'vamos precisar de', 'precisamos tambem de',
];
function limparRotulo(texto) {
  let atual = removerPrefixo(String(texto || '').replace(/\s+/g, ' ').trim());
  // Frase de contexto grudada no fim/meio sai inteira.
  atual = atual.replace(/\s*al[ée]m das? (habilidades|compet[êe]ncias|recursos) j[áa] (informad[ao]s|mencionad[ao]s|citad[ao]s).*$/i, '').trim();
  for (let vez = 0; vez < 3 && atual; vez++) {
    const base = semAcentosMinusculas(atual);
    const prefixo = PREFIXOS_VERBOSOS.find((x) => base.startsWith(x + ' '));
    if (!prefixo) break;
    atual = atual.slice(prefixo.length).trim();
  }
  // Cauda redundante: "... de som em montagem de backstage para som"
  // (a última palavra já aparece no começo) -> corta a cauda.
  const cauda = atual.match(/^(.*?)\s+em\s+.+\s+para\s+(\S+)$/i);
  if (cauda && semAcentosMinusculas(cauda[1]).includes(semAcentosMinusculas(cauda[2]))) {
    atual = cauda[1].trim();
  }
  return atual.replace(/[\s,;:.]+$/, '').trim();
}

// Funde duplicidades depois de montar os itens: mesmo texto normalizado
// e, nas habilidades, mesmo código CBO ("atores" + "atuação como ator"
// -> um item só; "cantores" + "canto" -> um item só), mantendo o rótulo
// mais limpo (o mais curto; em empate, o primeiro). Itens sem CBO só
// fundem por texto. Nunca inventa código: a fusão só descarta repetido.
function fundirItens(itens, tipo) {
  const porChave = new Map();
  const ordem = [];
  for (const item of itens) {
    const texto = limparRotulo(item.texto);
    if (!texto) continue;
    const limpo = { ...item, texto };
    const chave = tipo === 'habilidades' && limpo.cbo_codigo
      ? 'cbo:' + limpo.cbo_codigo
      : 'txt:' + normalizar(texto);
    const existente = porChave.get(chave);
    if (!existente) {
      porChave.set(chave, limpo);
      ordem.push(chave);
    } else if (texto.length < existente.texto.length) {
      porChave.set(chave, limpo);
    }
  }
  return ordem.map((chave) => porChave.get(chave)).slice(0, MAX_ITENS);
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
  const itens = separarItens(texto).map((t) => limparRotulo(t)).filter(Boolean);
  return fundirItens(
    tipo === 'recursos' ? itens.map((t) => itemRecurso(t)) : itens.map((t) => itemHabilidade(t)),
    tipo
  );
}

// Extração via IA. Devolve a lista de itens ou null em qualquer falha.
async function extrairViaIA(texto, tipo) {
  const prompt = tipo === 'recursos'
    ? [
        'Você organiza recursos de projetos comunitários a partir de texto livre ou ditado por voz, em português.',
        'Extraia cada recurso mencionado como um item curto, limpo e autossuficiente (ex.: "tintas", "caminhonete", "salão da igreja"), um item por recurso.',
        'Regras para o texto de cada item:',
        '- Sem prefixos da fala como "tenho", "temos", "precisamos de", "também temos", "eu posso oferecer".',
        '- O item precisa fazer sentido sozinho: mantenha o complemento que identifica o recurso ("salão da igreja", não só "salão", se o texto disser de onde é).',
        '- Preserve quantidades mencionadas ("duas caminhonetes", "10 litros de tinta").',
        'Exemplo: "temos tintas e madeira e também um salão da igreja para as reuniões" → itens: "tintas", "madeira", "salão da igreja para reuniões".',
        'Classifique cada item em UMA destas categorias fixas: ' + CATEGORIAS.join(', ') + '.',
        'Responda SOMENTE com um array JSON, sem texto fora dele, no formato: [{"texto":"tintas","categoria":"materiais"}].',
        'Preserve o sentido do texto e não invente recursos que não foram mencionados. Se o texto não mencionar nenhum recurso, responda [].',
        'Texto: ' + JSON.stringify(String(texto)),
      ].join('\n')
    : [
        'Você organiza habilidades de pessoas a partir de texto livre ou ditado por voz, em português.',
        'Extraia cada habilidade mencionada como um item curto, limpo e autossuficiente, um item por habilidade.',
        'Regras para o texto de cada item:',
        '- Sem prefixos da fala como "sei", "também sei", "eu sei", "eu consigo", "consigo", "eu faço", "trabalho com".',
        '- Tecnologias, ferramentas e áreas ficam ligadas à habilidade: "programação em Python" e "programação em C#", nunca "Python" ou "c#" soltos.',
        '- Verbos completos, com o complemento: "instalar e configurar computadores" pode ser um item só ou dois itens completos ("instalação de computadores", "configuração de computadores"), nunca um fragmento como "sei instalar" ou "instalar" sozinho.',
        '- O item precisa fazer sentido sozinho, fora da frase original.',
        '- Frases de contexto não viram item: em "além das habilidades já informadas, vamos precisar também de montadores de palco e infraestrutura de som", os itens são só "montadores de palco" e "infraestrutura de som".',
        '- Rótulo curto, de preferência o nome da ocupação no singular e no máximo 4 palavras: "ator", "cantor", "serviços gerais", "montador de palco", "técnico de som". Nada de frases como "realização de serviços gerais", "atuação como ator" ou "infraestrutura de som em montagem de backstage para som".',
        '- Nunca repita a mesma ocupação com palavras diferentes: "cantores" e "canto" são um item só ("cantor"); "atores" e "atuação como ator" são um item só ("ator").',
        'Exemplo completo: "cantores, atores e dançarinos, canto, atuação como ator, execução musical, realização de serviços gerais. Além das habilidades já informadas, vamos precisar também de montadores de palco e infraestrutura de som em montagem de backstage para som" → itens: "cantor", "ator", "dançarino", "músico instrumentista", "serviços gerais", "montador de palco", "técnico de som".',
        'Exemplo: "sei programar nas linguagens python e c# e também sei instalar e configurar computadores" → itens: "programação em Python", "programação em C#", "instalação e configuração de computadores".',
        'Para cada item, informe cbo_codigo (formato 9999-99) e cbo_titulo da ocupação correspondente na Classificação Brasileira de Ocupações (CBO 2002) — mesmo quando a habilidade vier descrita como ação ou competência ("canto", "atuação como ator", "execução musical", "montagem de palco", "infraestrutura de som", "serviços gerais"), normalize para a ocupação (cantor, ator, músico instrumentista, cenotécnico, técnico de som, auxiliar de serviços gerais) e informe o código dela. Só use null nos dois se não houver ocupação correspondente ou se você não tiver certeza — nunca invente um código.',
        'Responda SOMENTE com um array JSON, sem texto fora dele, no formato: [{"texto":"pedreiro","cbo_codigo":"7152-10","cbo_titulo":"Pedreiro"}].',
        'Preserve o sentido do texto e não invente habilidades que não foram mencionadas. Se o texto não mencionar nenhuma habilidade, responda [].',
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
  return fundirItens(itens, tipo);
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
  limparRotulo,
  fundirItens,
  extrairFallback,
  extrairViaIA,
  extrairItens,
};
