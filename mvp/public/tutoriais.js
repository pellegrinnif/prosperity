// Tutoriais em vídeo opcionais por fase (18 dez 2026, a partir das
// dificuldades reais da Miriam no cadastro): botão "Ver como funciona"
// que abre o vídeo com resumo em texto embaixo, sem bloquear a tela.
// Uso: <div data-tutorial="tutorial2-completar-cadastro" data-resumo="..."></div>
document.querySelectorAll('[data-tutorial]').forEach((area, indice) => {
  const arquivo = area.dataset.tutorial;
  const resumo = area.dataset.resumo || '';
  area.innerHTML =
    '<button type="button" class="secundario">▶ Ver como funciona (1 minuto)</button>' +
    '<div style="display:none; margin-top:0.8rem">' +
    '<video controls playsinline preload="none" style="width:100%; max-width:420px; border-radius:12px" src="/tutoriais/' + arquivo + '.mp4"></video>' +
    (resumo ? '<p class="muted">' + resumo + '</p>' : '') +
    '</div>';
  const botao = area.querySelector('button');
  const caixa = area.querySelector('div');
  botao.addEventListener('click', () => {
    const abrir = caixa.style.display === 'none';
    caixa.style.display = abrir ? '' : 'none';
    if (abrir) caixa.querySelector('video').play().catch(() => {});
  });
});
