// Normalização de habilidades, competências e recursos para o match.
//
// Heurística (definida no escopo do MVP): a normalização aproxima variações
// de escrita da mesma palavra para que o match por interseção de listas
// funcione sem IA. Passos, nesta ordem:
//   1. minúsculas e remoção de acentos ("Pintores" -> "pintores");
//   2. remoção de espaços nas pontas;
//   3. se terminar com "s", remove o "s" (plural -> singular: "pintores" -> "pintore");
//   4. se terminar com "re", remove o "e" final ("pintore" -> "pintor");
//   5. se for palavra única (sem espaço) terminando em "a", troca o "a"
//      final por "o" ("jardineira" -> "jardineiro", "bióloga" -> "biólogo").
//      Expressões com espaço NÃO passam por esta regra
//      ("auxiliar de cozinha" fica como está).
// A normalização é aplicada na escrita (cadastro, edição de perfil,
// criação/edição de projeto) e o match usa as colunas *_norm com o
// operador && do PostgreSQL.

function normalizar(texto) {
  if (texto === null || texto === undefined) return '';
  let s = String(texto)
    .normalize('NFD') // separa acentos das letras
    .replace(/[\u0300-\u036f]/g, '') // remove os acentos
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' '); // colapsa espaços internos
  if (!s) return '';
  if (s.endsWith('s')) s = s.slice(0, -1);
  if (s.endsWith('re')) s = s.slice(0, -1); // remove o "e" final
  if (!s.includes(' ') && s.endsWith('a')) s = s.slice(0, -1) + 'o';
  return s;
}

// Normaliza uma lista de strings, removendo vazios e duplicados.
function normalizarLista(lista) {
  if (!Array.isArray(lista)) return [];
  const vistos = new Set();
  const saida = [];
  for (const item of lista) {
    const n = normalizar(item);
    if (n && !vistos.has(n)) {
      vistos.add(n);
      saida.push(n);
    }
  }
  return saida;
}

// Converte entrada de formulário (string separada por vírgula ou quebra de
// linha, ou array) numa lista limpa de valores originais (não normalizados).
function parseLista(valor) {
  if (Array.isArray(valor)) {
    // Itens podem vir como objetos { texto, remoto } (match remoto,
    // 16 dez 2026): a lista de textos continua sendo só os textos.
    return valor
      .map((v) => String(v && typeof v === 'object' ? (v.texto || '') : v).trim())
      .filter(Boolean);
  }
  if (typeof valor === 'string') {
    return valor.split(/[,\n;]+/).map((v) => v.trim()).filter(Boolean);
  }
  return [];
}

// Texto original descrito pela pessoa no bloco único de habilidades/
// recursos (13 dez 2026): guardado junto com os itens organizados.
// undefined = campo não enviado (manter o atual); vazio vira null.
function textoOriginal(valor) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  const texto = String(valor).trim().slice(0, 5000);
  return texto || null;
}

module.exports = { normalizar, normalizarLista, parseLista, textoOriginal };
