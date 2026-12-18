// Match graduado entre usuário e projeto (12 dez 2026).
//
// Substitui o match binário por texto: agora cada item que casa pontua
// conforme a força da correspondência, e os projetos recomendados são
// ordenados por score (depois por distância). O raio de 1 km continua
// sendo o filtro de proximidade (na rota de recomendados).
//
// Habilidades (usuário x necessárias do projeto), do mais forte ao mais fraco:
//   código CBO exato ............ 10
//   mesma família CBO (4 dígitos)  6
//   mesmo subgrupo CBO (3 dígitos) 3
//   palavra-chave em comum ....... 2  (rede de segurança: habilidade sem
//                                      código CBO continua casando por texto)
// Recursos (usuário x necessários do projeto):
//   mesma categoria + palavra .... 6
//   palavra em comum ............. 4
//   só a mesma categoria ......... 2  ('outros' nunca casa só por categoria)
//
// Cada item do projeto casa com no máximo um item do usuário (e vice-versa),
// pelo pareamento guloso do maior peso para o menor — assim a mesma
// habilidade não conta duas vezes. O motivo é legível e cita os itens que
// casaram, ex.: "Habilidade: pedreiro (CBO 7152-10) · Recurso: tintas (materiais)".
const { normalizar } = require('./normalize');
const { ROTULOS_CATEGORIA } = require('./recursos');

const PESOS = {
  habilidade: { cbo_exato: 10, cbo_familia: 6, cbo_subgrupo: 3, palavra: 2 },
  recurso: { categoria_e_palavra: 6, palavra: 4, categoria: 2 },
};

// Família = 4 primeiros dígitos do código (7152 de 7152-10);
// subgrupo = 3 primeiros dígitos (715).
function familiaCBO(codigo) {
  return codigo ? String(codigo).slice(0, 4) : null;
}
function subgrupoCBO(codigo) {
  return codigo ? String(codigo).slice(0, 3) : null;
}

const PALAVRAS_VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'para', 'com', 'em']);

// Palavras significativas de um item normalizado. Cada palavra é
// normalizada de novo, sozinha, para a comparação casar singular com
// plural e feminino com masculino mesmo dentro de expressões
// ("ferramentas" -> "ferramento" casa com "ferramentas de jardinagem").
function tokens(textoNorm) {
  return String(textoNorm || '')
    .split(' ')
    .map((t) => normalizar(t))
    .filter((t) => t.length > 2 && !PALAVRAS_VAZIAS.has(t));
}

// Equivalências curadas atividade <-> ocupação, para a rede de
// segurança por palavra-chave: quem escreve "pintura" (sem código CBO,
// porque pintura não é uma ocupação) ainda casa com um projeto que pede
// "pintores". Isto NÃO classifica ninguém na CBO — só ajuda o match.
// Formas já normalizadas (sem acento, feminino virando masculino).
const EQUIVALENCIAS = [
  ['pinturo', 'pintor', 'pintoro'], // pintura / pintor(a)
  ['alvenario', 'pedreiro'], // alvenaria / pedreiro(a)
  ['culinario', 'cozinheiro', 'cozinho'], // culinária / cozinheiro(a) / cozinha
  ['botanico', 'biologo'], // botânica(o) / biólogo(a)
];

function tokensEquivalentes(x, y) {
  if (x === y) return true;
  // Prefixo comum longo: "jardinagem" ~ "jardineiro", "costura" ~
  // "costureiro", "bordado" ~ "bordadeira".
  let comum = 0;
  while (comum < x.length && comum < y.length && x[comum] === y[comum]) comum++;
  if (comum >= 5) return true;
  return EQUIVALENCIAS.some((grupo) => grupo.includes(x) && grupo.includes(y));
}

// Palavra-chave em comum: textos normalizados iguais, ou cada palavra
// significativa de um texto tem equivalente no outro ("ferramentas"
// casa com "ferramentas de jardinagem"; "pintura" casa com "pintores").
function palavraEmComum(normA, normB) {
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const a = tokens(normA);
  const b = tokens(normB);
  if (!a.length || !b.length) return false;
  return (
    a.every((t) => b.some((u) => tokensEquivalentes(t, u))) ||
    b.every((t) => a.some((u) => tokensEquivalentes(t, u)))
  );
}

// Classifica o pareamento de duas habilidades.
// Devolve { tipo, peso } ou null (sem correspondência).
function parearHabilidade(itemUsuario, itemProjeto) {
  const codU = itemUsuario.cbo_codigo || null;
  const codP = itemProjeto.cbo_codigo || null;
  if (codU && codP) {
    if (codU === codP) return { tipo: 'cbo_exato', peso: PESOS.habilidade.cbo_exato };
    if (familiaCBO(codU) === familiaCBO(codP)) return { tipo: 'cbo_familia', peso: PESOS.habilidade.cbo_familia };
    if (subgrupoCBO(codU) === subgrupoCBO(codP)) return { tipo: 'cbo_subgrupo', peso: PESOS.habilidade.cbo_subgrupo };
  }
  if (palavraEmComum(itemUsuario.texto_norm, itemProjeto.texto_norm)) {
    return { tipo: 'palavra', peso: PESOS.habilidade.palavra };
  }
  return null;
}

// Classifica o pareamento de dois recursos.
function parearRecurso(itemUsuario, itemProjeto) {
  const mesmaCategoria =
    itemUsuario.categoria && itemProjeto.categoria &&
    itemUsuario.categoria === itemProjeto.categoria &&
    itemUsuario.categoria !== 'outros';
  const palavra = palavraEmComum(itemUsuario.texto_norm, itemProjeto.texto_norm);
  if (mesmaCategoria && palavra) return { tipo: 'categoria_e_palavra', peso: PESOS.recurso.categoria_e_palavra };
  if (palavra) return { tipo: 'palavra', peso: PESOS.recurso.palavra };
  if (mesmaCategoria) return { tipo: 'categoria', peso: PESOS.recurso.categoria };
  return null;
}

// Pareamento guloso: maior peso primeiro; cada item (dos dois lados)
// entra em no máximo um par.
function parear(itensUsuario, itensProjeto, funcaoParear) {
  const candidatos = [];
  itensProjeto.forEach((itemProjeto, ip) => {
    itensUsuario.forEach((itemUsuario, iu) => {
      const par = funcaoParear(itemUsuario, itemProjeto);
      if (par) candidatos.push({ ip, iu, ...par, itemUsuario, itemProjeto });
    });
  });
  candidatos.sort((a, b) => b.peso - a.peso);
  const usadosProjeto = new Set();
  const usadosUsuario = new Set();
  const pares = [];
  for (const c of candidatos) {
    if (usadosProjeto.has(c.ip) || usadosUsuario.has(c.iu)) continue;
    usadosProjeto.add(c.ip);
    usadosUsuario.add(c.iu);
    pares.push(c);
  }
  return pares;
}

function rotuloCategoria(categoria) {
  return (ROTULOS_CATEGORIA[categoria] || categoria || '').toLowerCase();
}

// Trecho do motivo para um par de habilidades.
function motivoHabilidade(par) {
  const nomeProjeto = par.itemProjeto.texto;
  const nomeUsuario = par.itemUsuario.texto;
  switch (par.tipo) {
    case 'cbo_exato':
      return `Habilidade: ${nomeProjeto} (CBO ${par.itemProjeto.cbo_codigo})`;
    case 'cbo_familia':
      return `Habilidade parecida: você sabe ${nomeUsuario} e o projeto precisa de ${nomeProjeto} (mesma família CBO ${familiaCBO(par.itemProjeto.cbo_codigo)})`;
    case 'cbo_subgrupo':
      return `Habilidade da mesma área: você sabe ${nomeUsuario} e o projeto precisa de ${nomeProjeto} (CBO ${par.itemUsuario.cbo_codigo} e ${par.itemProjeto.cbo_codigo})`;
    default:
      return nomeUsuario.toLowerCase() === nomeProjeto.toLowerCase()
        ? `Habilidade: ${nomeProjeto}`
        : `Habilidade: você sabe ${nomeUsuario} e o projeto precisa de ${nomeProjeto}`;
  }
}

// Trecho do motivo para um par de recursos.
function motivoRecurso(par) {
  const nomeProjeto = par.itemProjeto.texto;
  const nomeUsuario = par.itemUsuario.texto;
  switch (par.tipo) {
    case 'categoria_e_palavra':
      return `Recurso: ${nomeProjeto} (${rotuloCategoria(par.itemProjeto.categoria)})`;
    case 'palavra':
      return `Recurso: ${nomeProjeto}`;
    default:
      return `Recurso da mesma categoria (${rotuloCategoria(par.itemProjeto.categoria)}): você oferece ${nomeUsuario} e o projeto precisa de ${nomeProjeto}`;
  }
}

// Normaliza um item vindo do banco ou de lista simples para o formato
// { texto, texto_norm, cbo_codigo, cbo_titulo, categoria }.
function prepararItem(item) {
  if (typeof item === 'string') {
    return { texto: item, texto_norm: normalizar(item), cbo_codigo: null, cbo_titulo: null, categoria: null };
  }
  const texto = item.texto_original || item.texto || '';
  return {
    texto,
    texto_norm: item.texto_norm || normalizar(texto),
    cbo_codigo: item.cbo_codigo || null,
    cbo_titulo: item.cbo_titulo || null,
    categoria: item.categoria || null,
    remoto: item.remoto === true,
  };
}

// Pontua o match entre um usuário e um projeto.
// usuario/projeto: { habilidades: [...], recursos: [...] } com itens no
// formato de prepararItem (ou strings simples).
// Devolve { score, motivo, itens_em_comum, detalhes }.
function pontuarMatch(usuario, projeto) {
  const habU = (usuario.habilidades || []).map(prepararItem);
  const habP = (projeto.habilidades || []).map(prepararItem);
  const recU = (usuario.recursos || []).map(prepararItem);
  const recP = (projeto.recursos || []).map(prepararItem);

  const paresHab = parear(habU, habP, parearHabilidade);
  const paresRec = parear(recU, recP, parearRecurso);
  const pares = [...paresHab, ...paresRec].sort((a, b) => b.peso - a.peso);
  const score = pares.reduce((soma, p) => soma + p.peso, 0);

  const comRemoto = (trecho, par) => (par.itemProjeto.remoto ? trecho + ' (à distância)' : trecho);
  const trechos = [
    ...paresHab.sort((a, b) => b.peso - a.peso).map((p) => comRemoto(motivoHabilidade(p), p)),
    ...paresRec.sort((a, b) => b.peso - a.peso).map((p) => comRemoto(motivoRecurso(p), p)),
  ];
  const MAX_TRECHOS = 4;
  let motivo = trechos.slice(0, MAX_TRECHOS).join(' · ');
  if (trechos.length > MAX_TRECHOS) motivo += ` · e mais ${trechos.length - MAX_TRECHOS} correspondência(s)`;

  return {
    score,
    // Correspondência forte: qualquer par que não seja só "mesma
    // categoria de recurso". Categoria sozinha (ex.: agulhas/linhas em
    // Materiais casando com qualquer projeto que peça materiais) não
    // basta para recomendar — relato do Fernando em 17 dez 2026, perfil
    // da Miriam recebendo todos os projetos próximos.
    tem_correspondencia_forte: pares.some((par) => par.tipo !== 'categoria'),
    motivo,
    itens_em_comum: pares.map((p) => p.itemProjeto.texto),
    itens_remotos_em_comum: pares.filter((p) => p.itemProjeto.remoto).map((p) => p.itemProjeto.texto),
    detalhes: pares.map((p) => ({
      tipo: p.tipo,
      peso: p.peso,
      item_usuario: p.itemUsuario.texto,
      item_projeto: p.itemProjeto.texto,
      remoto: p.itemProjeto.remoto === true,
    })),
  };
}

module.exports = {
  PESOS,
  familiaCBO,
  subgrupoCBO,
  palavraEmComum,
  parearHabilidade,
  parearRecurso,
  pontuarMatch,
};
