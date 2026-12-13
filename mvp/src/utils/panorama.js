// Página de rosto pública (13 dez 2026): estatísticas agregadas do
// "Panorama hoje" e cartões da vitrine "Acontecendo no seu bairro".
//
// PRIVACIDADE: nada aqui carrega dado pessoal — só contagens, título do
// projeto, bairro/cidade derivados do texto de localização e o texto da
// conquista (que já é público na rota de conquistas do projeto). Nenhum
// nome, e-mail, telefone ou id de usuário/projeto sai por estas funções.

const UFS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS',
  'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC',
  'SP', 'SE', 'TO',
]);

// Interpreta o texto livre de localização ("Centro, São José do Rio Preto",
// "São José do Rio Preto/SP", "Rio Preto - SP", "São José do Rio Preto").
// Reserva para cadastros antigos: desde o endereço com mapa (13 dez 2026),
// cidade/UF/bairro estruturados têm preferência (ver localDeRegistro).
// A derivação é conservadora: UF só quando aparece como sigla conhecida
// no fim, cidade é o último segmento antes da UF e bairro é o primeiro
// segmento quando há vírgula. Sem texto, tudo null.
function parseLocalizacao(texto) {
  const limpo = String(texto || '').trim();
  if (!limpo) return { bairro: null, cidade: null, uf: null };

  let resto = limpo;
  let uf = null;
  const mUf = resto.match(/(?:[/\-,]\s*)([A-Za-z]{2})\.?\s*$/);
  if (mUf && UFS.has(mUf[1].toUpperCase())) {
    uf = mUf[1].toUpperCase();
    resto = resto.slice(0, mUf.index).trim().replace(/[,/\-]+$/, '').trim();
  }

  const partes = resto.split(',').map((p) => p.trim()).filter(Boolean);
  if (!partes.length) return { bairro: null, cidade: null, uf };
  const cidade = partes[partes.length - 1];
  const bairro = partes.length > 1 ? partes[0] : null;
  return { bairro, cidade, uf };
}

function chaveCidade(cidade, uf) {
  return (cidade || '').toLowerCase() + '|' + (uf || '');
}

// Bairro/cidade/UF de um registro: estruturado (endereço com mapa) quando
// existir; senão, derivado do texto livre. Aceita a linha do banco
// ({ localizacao_texto, bairro, cidade, uf }) ou só o texto (formato antigo).
function localDeRegistro(registro) {
  if (!registro || typeof registro === 'string') {
    return parseLocalizacao(registro);
  }
  const doTexto = parseLocalizacao(registro.localizacao_texto);
  const ufEstruturada = registro.uf && UFS.has(String(registro.uf).toUpperCase())
    ? String(registro.uf).toUpperCase() : null;
  return {
    bairro: registro.bairro || doTexto.bairro,
    cidade: registro.cidade || doTexto.cidade,
    uf: ufEstruturada || doTexto.uf,
  };
}

// Monta o objeto do dashboard a partir das contagens do banco e da lista
// de localizações (projetos ativos + usuários ativos; linhas com
// cidade/UF estruturados ou só o texto livre).
function montarPanorama(contagens, localizacoes) {
  const cidades = new Set();
  const estados = new Set();
  for (const registro of localizacoes || []) {
    const { cidade, uf } = localDeRegistro(registro);
    if (cidade) cidades.add(chaveCidade(cidade, uf));
    if (uf) estados.add(uf);
  }
  const n = (v) => Math.max(0, parseInt(v, 10) || 0);
  return {
    projetos_ativos: n(contagens.projetos_ativos),
    projetos_novos_semana: n(contagens.projetos_novos_semana),
    pessoas_conectadas: n(contagens.pessoas_conectadas),
    pessoas_novas_semana: n(contagens.pessoas_novas_semana),
    cidades: cidades.size,
    estados: estados.size,
    conquistas_mes: n(contagens.conquistas_mes),
    conquistas_total: n(contagens.conquistas_total),
  };
}

function truncar(texto, max) {
  const t = String(texto || '').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

// Cartões da vitrine: propostas (projetos ativos recentes) e conquistas
// recentes, intercalados por data (mais recentes primeiro). Só campos de
// exibição — sem ids, sem nomes de pessoas.
function montarVitrine(projetos, conquistas, limite) {
  const max = limite || 12;
  const cartoes = [];
  for (const p of projetos || []) {
    const { bairro, cidade, uf } = localDeRegistro(p);
    cartoes.push({
      tipo: 'proposta',
      titulo: truncar(p.titulo, 90),
      detalhe: truncar(p.descricao, 140),
      local: [bairro, cidade, uf].filter(Boolean).join(' · ') || null,
      imagem: p.imagem_path || null,
      data: p.criado_em,
    });
  }
  for (const c of conquistas || []) {
    const { bairro, cidade, uf } = localDeRegistro(c);
    cartoes.push({
      tipo: 'conquista',
      titulo: truncar(c.projeto_titulo, 90),
      detalhe: truncar(c.descricao, 140),
      local: [bairro, cidade, uf].filter(Boolean).join(' · ') || null,
      imagem: c.imagem_path || null,
      data: c.data_registro,
    });
  }
  cartoes.sort((a, b) => new Date(b.data) - new Date(a.data));
  return cartoes.slice(0, max);
}

module.exports = { parseLocalizacao, localDeRegistro, montarPanorama, montarVitrine };
