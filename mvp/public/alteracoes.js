// "Salvar alterações" só habilita quando algo mudou (13 dez 2026,
// pedido do Fernando após testar no celular).
//
// Nas telas de edição (perfil e edição do projeto), o botão de salvar
// nasce desabilitado e só habilita quando algum campo difere do valor
// carregado — texto digitado, chips de habilidades/recursos (após
// Organizar, corrigir ou remover), endereço escolhido ou pino movido.
// Voltar ao valor original desabilita de novo: a comparação é pelo
// VALOR do estado, não por "mexeu alguma vez".
//
// Uso nas telas:
//   const vigia = vigiarAlteracoes(formulario, botaoSalvar, () => ({
//     nome: campoNome.value, endereco: campoEndereco.obter(), ...
//   }));
//   // depois de preencher o formulário com os dados carregados:
//   vigia.registrarBase();
//   // depois de salvar com sucesso (se a tela não recarregar os dados):
//   vigia.registrarBase();
//
// Campos preenchidos programaticamente ao carregar não contam como
// alteração porque a base é registrada DEPOIS do preenchimento. O
// bloco de itens (extracao.js) e o campo de endereço (endereco.js)
// avisam mudanças assíncronas (Organizar, escolher da lista, arrastar
// o pino) com o evento "pp-alterado" borbulhando até o formulário;
// digitação e cliques comuns são ouvidos direto no formulário.

function serializarEstado(estado) {
  return JSON.stringify(estado === undefined ? null : estado);
}

function estadoAlterado(baseSerializada, estadoAtual) {
  return serializarEstado(estadoAtual) !== baseSerializada;
}

function vigiarAlteracoes(formulario, botao, obterEstado) {
  let base = null; // null = dados ainda não carregados

  function verificar() {
    if (base === null) return;
    const alterado = estadoAlterado(base, obterEstado());
    botao.disabled = !alterado;
    const aviso = formulario.querySelector ? formulario.querySelector('[data-aviso-alteracoes]') : null;
    if (aviso) aviso.textContent = alterado ? 'Você tem alterações não salvas.' : '✓ Tudo salvo.';
  }

  function registrarBase() {
    base = serializarEstado(obterEstado());
    botao.disabled = true;
  }

  // O setTimeout deixa o manipulador do próprio campo (clique num
  // chip, escolha na lista) terminar antes de comparar os valores.
  ['input', 'change', 'click', 'pp-alterado'].forEach((evento) => {
    formulario.addEventListener(evento, () => setTimeout(verificar, 0));
  });

  botao.disabled = true;
  return { registrarBase, verificar };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { serializarEstado, estadoAlterado, vigiarAlteracoes };
}
