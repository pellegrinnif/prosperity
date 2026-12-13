# Identidade visual — Plataforma Prosperidade

Aprovada pelo Fernando em 13 dez 2026, a partir de mockups conceituais gerados
para julgamento visual (números e textos dos mockups são ilustrativos).
Mockups em `docs/mockups/`: tela inicial com dashboard, tela de projetos,
tela de conversa (chat) e referência do logo.

## Conceito

- **Verde** como cor principal: esperança, crescimento, território, vida que
  brota no bairro. Degradê de verde folha para verde esmeralda nos cabeçalhos
  e na tela de apresentação.
- **Acento quente âmbar/terracota**: acolhimento, gente, mão estendida.
  Botões principais, destaques e o logo.
- **Cinza suave** nos fundos e detalhes: confiança, respiro, leitura calma.
  Cartões brancos sobre fundo cinza bem claro.

## Paleta (valores de referência dos mockups)

| Papel | Cor | Uso |
|---|---|---|
| Verde principal | `#128A42` → `#0A6B36` → `#075C2E` (degradê; banner de boas-vindas até `#064E27`) | cabeçalhos, tela de apresentação, botões secundários |
| Verde claro | `#E3F2E7` | balões próprios no chat, fundos de destaque suave |
| Âmbar/terracota | `#E8873A` | botão principal (Criar conta), logo, ícones de destaque |
| Cinza de fundo | `#F4F5F4` | fundo geral das telas internas |
| Cinza de texto | `#2B2F2C` / `#6B726D` | texto principal / texto secundário |
| Branco | `#FFFFFF` | cartões, balões recebidos |

Ajustar os tons finais na implementação garantindo contraste AA para texto
(botão âmbar com texto branco grande; texto pequeno sempre em cinza escuro
ou verde escuro sobre fundo claro).

Refino de 13 dez 2026 (validação no Dell): o degradê original
(`#159947 → #0B7A3E`) parecia verde sólido. Amplitude maior, do verde
luminoso ao esmeralda profundo, com brilhos suaves e formas decorativas
translúcidas (anel e folha) só em CSS nos cantos livres do banner de
boas-vindas, e versão contida no cabeçalho interno. Sem imagem externa,
sem animação. Contraste do texto branco: 4,43:1 sobre o verde luminoso
(texto grande/negrito), 6,63:1 e 8,14:1 sobre os tons onde ficam a
frase e a navegação.

## Logo

Duas mãos abertas sustentando uma casa, em traço âmbar, ao lado do nome
"Projeto Prosperidade" em duas linhas. Delicado e alinhado à proposta:
cuidado, acolhimento e território. Referência recortada do mockup em
`docs/mockups/logo-referencia.png` — na implementação, redesenhar como SVG
vetorial simples a partir dessa referência (sem depender de fonte externa),
para uso em cabeçalho, favicon e tela de apresentação.

## Tipografia

Mockups usam fonte sem serifa humanista, arredondada e legível (família tipo
Poppins/Inter). Para custo zero e funcionamento sem depender de CDN:
pilha de fontes do sistema (`system-ui, "Segoe UI", Roboto, sans-serif`) com
pesos 400/600/800, ou fonte livre auto-hospedada (Inter) se o piloto pedir.
Tamanhos generosos e botões grandes: acessibilidade é coração da proposta
(pessoas com deficiência visual/motora e analfabetos funcionais).

## Tela inicial de apresentação (página de rosto)

Estrutura aprovada no mockup:

1. Topo em degradê verde: logo, boas-vindas, frase do projeto
   ("Conectando quem precisa com quem sabe resolver, no seu bairro") e
   botões grandes **Criar conta** / **Já tenho conta**.
2. **Dashboard "Panorama hoje"**: cartões de indicadores motivadores —
   projetos ativos, pessoas conectadas, cidades e estados alcançados,
   conquistas recentes (com variação no período, ex.: "+3 esta semana").
   Indicadores futuros, com massa crítica: habilidades mais oferecidas e
   mais procuradas no território; mapa simples de onde já há projetos.
3. **Vitrine rolando automaticamente** ("Acontecendo no seu bairro"):
   cartões de propostas de projetos e conquistas recentes, com etiquetas
   **Proposta**/**Conquista**, ilustração acolhedora e informação mínima
   (bairro, voluntários, o que falta). **Privacidade:** preservar detalhes
   da fonte — conquistas de forma agregada ou só com o que o projeto
   autorizar mostrar; nenhum dado pessoal de participantes.
4. No piloto, com poucos usuários, números pequenos e honestos: a tela
   começa mostrando mais histórias e menos contadores; os indicadores
   ganham destaque conforme a rede cresce. Nunca inflar números.

## Telas internas

- **Projetos**: cabeçalho verde, "Projetos recomendados para você" antes de
  "Meus projetos"; cartão com imagem, título, bairro/distância, etiquetas de
  habilidades necessárias e botão "Quero participar".
- **Conversa (chat do projeto)**: abas grandes **Projeto**/**Conversa**;
  balões brancos (recebidos) e verde claro (próprios); foto e mensagem de
  voz com play e duração; caixa de texto com botões grandes de foto,
  microfone e enviar.
- Cadastro e perfil seguem a mesma paleta e o bloco único de
  habilidades/recursos (caixa com Falar à direita, Organizar abaixo).

## Sequência combinada

1. Correções rápidas (f30b130) — validado no Dell em 13 dez 2026.
2. Fusão dos blocos de habilidades/recursos (5c6ec49) — aguardando push.
3. **Página de rosto + paleta** (este documento) — próximo incremento.
4. Endereço com mapa (OpenStreetMap/Nominatim + Leaflet, custo zero) e
   login Google.
