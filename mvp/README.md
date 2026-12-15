# MVP — Plataforma Prosperidade

Reconstrução do MVP da Plataforma Prosperidade: conecta pessoas, habilidades e projetos na mesma região (raio de até 1 km), com match graduado (código CBO, categorias de recursos e palavra-chave), imagem do projeto, extração de itens de texto livre/fala, chat com texto, foto e mensagem de voz, transcrição de voz gravada (quando o ditado do navegador não funciona), edição do projeto pelo dono, conquistas, denúncias e o básico da LGPD — tudo em português. A IA é opcional (chave gratuita); sem ela, tudo funciona pelo caminho determinístico.

> **Incremento de 12 dez 2026 (noite):** modelo de IA atualizável (`GEMINI_MODEL`, padrão `gemini-flash-lite-latest`, com reservas no 404 e diagnóstico no log do servidor — o modelo antigo `gemini-1.5-flash` não existe para chaves novas e a falha era silenciosa), prompt de extração melhor (itens limpos e autossuficientes) e fallback sem fragmentos como "sei instalar", **transcrição de áudio no servidor** (`POST /api/transcrever`) como alternativa ao ditado do navegador, e **edição do projeto pelo dono** na página do projeto. Verificado com `npm test` (inclui `test/transcrever.test.js`, com a IA mockada: 503/400/429/502, sucesso e descida de modelos no 404) e smoke test em PostgreSQL 16 (14 verificações: editar como dono, 403 como não dono, recomendados refletindo a edição, participante aprovada mantida, transcrever sem chave → 503). O caminho com IA de verdade (chave real) é testado no Dell.
>
> **Verificado em 12 dez 2026:** instalação do zero (schema + seed + migration-cbo + migration-extracao-match, esta última rodada duas vezes para provar a idempotência) em PostgreSQL 16 e smoke test com **49 verificações** passando: cadastro com campo único, extração sem chave de IA (autenticada e anônima), recomendados com match graduado e motivo, criar projeto com imagem (upload real, troca e remoção), foto e voz no chat com privacidade (não participante recebe 403, sem login 401), rejeições de tipo/tamanho/duração, exportação LGPD com os dados novos e exclusão de conta apagando os arquivos de mídia do disco. O que **não** foi verificado: o caminho com IA real (não havia chave na VM de teste) e a interface de chips/gravação de voz num navegador real — testar no Chrome do Dell. Na máquina do Fernando (Ubuntu 20.04, PostgreSQL 14+) basta repetir o passo a passo abaixo — o SQL usa apenas recursos presentes do PostgreSQL 14 em diante.

## Usuários de exemplo (seed)

Senha de **todos** os usuários de exemplo: **`prosperidade123`**

| Usuário | E-mail | Habilidades |
|---|---|---|
| Fernando Pelegrini | fernando@projetoprosperidade.org | pintor, pedreiro |
| Marina Silva | marina@exemplo.org | cozinheira, auxiliar de cozinha |
| Ana Souza | ana@exemplo.org | bióloga, jardineira |

Projetos de exemplo (São José do Rio Preto): 123 "revitalizar a cidade" (Fernando), 102 "feijoada comunitária" (Marina), 205 "horta comunitária" (Ana). Ana já está aprovada no projeto 123.

## Instalação no Ubuntu 20.04

### 1. Instalar o Node.js 20 (via NodeSource)

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version   # deve mostrar v20.x
```

### 2. Criar o banco e o usuário no PostgreSQL

```bash
sudo -u postgres psql
```

Dentro do `psql`:

```sql
CREATE DATABASE prosperidade;
CREATE USER prosperidade WITH PASSWORD 'troque-esta-senha';
GRANT ALL PRIVILEGES ON DATABASE prosperidade TO prosperidade;
\q
```

### 3. Criar as tabelas e os dados de exemplo

```bash
cd ~/workspace/projeto-prosperidade/plataforma/mvp   # ou o caminho onde está o projeto
psql -d prosperidade -f db/schema.sql
psql -d prosperidade -f db/seed.sql
psql -d prosperidade -f db/migration-cbo.sql   # classificações CBO (pode rodar mais de uma vez)
psql -d prosperidade -f db/migration-extracao-match.sql   # imagem, campo único, extração/match e mídia no chat (idempotente)
psql -d prosperidade -f db/migration-texto-original.sql   # texto original do bloco único de habilidades/recursos (idempotente)
psql -d prosperidade -f db/migration-endereco.sql   # endereço estruturado do autocomplete com mapa (idempotente)
psql -d prosperidade -f db/migration-google-login.sql   # login com Google (idempotente)
psql -d prosperidade -f db/migration-notificacoes.sql   # avisos in-app (idempotente)
```

**Atualizando uma instalação que já existe** (ex.: o Dell, depois de um `git pull`): rode só a migração nova e reinicie o servidor — ela funde competências em habilidades, classifica os projetos e recursos já cadastrados e cria as colunas de mídia do chat, sem apagar nada:

```bash
cd ~/Projetos/prosperity && git pull
cd mvp
psql -h localhost -U prosperidade -d prosperidade_mvp -f db/migration-endereco.sql
psql -h localhost -U prosperidade -d prosperidade_mvp -f db/migration-google-login.sql
psql -h localhost -U prosperidade -d prosperidade_mvp -f db/migration-notificacoes.sql
# pare o servidor com Ctrl+C e suba de novo:
npm run dev
```

### 4. Configurar as variáveis de ambiente

```bash
cp .env.example .env
nano .env
```

Preencha ao menos:

```
DATABASE_URL=postgres://prosperidade:troque-esta-senha@localhost:5432/prosperidade
JWT_SECRET=uma-string-longa-e-aleatoria-qualquer
PORT=3000
```

SMTP é opcional: sem ele, os e-mails de notificação são apenas registrados no log do servidor e o fluxo continua normalmente.

`GEMINI_API_KEY` é opcional: sem ela, a classificação CBO usa só o mapa curado, a extração de texto livre usa o separador determinístico, as categorias de recursos vêm do dicionário de palavras-chave e a transcrição de voz gravada fica indisponível (o ditado do Chrome e a digitação continuam); com ela (chave gratuita do Google AI Studio), a IA sugere códigos para as habilidades sem correspondência no mapa, extrai os itens do texto livre, classifica os recursos que o dicionário não reconheceu e transcreve o áudio gravado. Sem chave ou com falha na chamada, nada quebra — e a falha aparece no log do servidor (status HTTP e modelo, nunca a chave). `GEMINI_MODEL` também é opcional: sem definir, o servidor usa `gemini-flash-lite-latest` (o Flash-Lite atual, de maior cota gratuita) e, se a primeira tentativa falhar por modelo inexistente para a chave (HTTP 404), timeout ou erro de rede, tenta uma vez o modelo de reserva `gemini-3.1-flash-lite` (no máximo 2 tentativas por operação). O prazo da extração/classificação é de 20s — configurável via `GEMINI_TIMEOUT_MS` no `.env` — e o da transcrição de áudio, 30s; com 8s o Organizar caía para o fallback por timeout (13 dez 2026). Veja "Classificação CBO das habilidades", "Extração de texto livre" e "Transcrição de voz gravada" abaixo.

### 5. Instalar as dependências e rodar

```bash
npm install
npm run dev
```

Abra http://localhost:3000 no navegador.

Para rodar em produção (sem recarregar a cada mudança): `npm start`.

### 6. Verificar a sintaxe (sem precisar do banco)

```bash
npm test
```

## Testando cada fluxo com curl

Guarde o token do login numa variável:

```bash
# Cadastro (termo_uso=true é obrigatório; sem ele, o cadastro é recusado com 400)
curl -s -X POST http://localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"nome":"Teste Silva","email":"teste@exemplo.org","senha":"senha123","localizacao_texto":"Centro, São José do Rio Preto","latitude":-20.8115,"longitude":-49.3755,"habilidades":["pintor","pintura"],"recursos":["pincéis"],"consentimentos":{"termo_uso":true,"localizacao":true,"match_automatizado":true,"emails_notificacoes":true,"compartilhamento_terceiros":false}}'

# Login com o usuário de exemplo Fernando
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"fernando@projetoprosperidade.org","senha":"prosperidade123"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
echo $TOKEN

# Projetos recomendados (match graduado: score + motivo legível; Fernando casa com o 123 por CBO exato)
# Extrair itens de texto livre (sem chave de IA, usa o fallback determinístico)
curl -s -X POST http://localhost:3000/api/extrair \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"texto":"precisamos de pedreiros, pintores e alguém de bordado","tipo":"habilidades"}'
curl -s -X POST http://localhost:3000/api/extrair \
  -H 'Content-Type: application/json' \
  -d '{"texto":"tenho tintas, madeira e uma caminhonete","tipo":"recursos"}'
curl -s http://localhost:3000/api/projects/recommended -H "Authorization: Bearer $TOKEN"

# Lista pública de projetos
curl -s "http://localhost:3000/api/projects?q=horta"

# Página de rosto pública: panorama (indicadores agregados) e vitrine
curl -s http://localhost:3000/api/publico/panorama
curl -s http://localhost:3000/api/publico/vitrine

# Criar um projeto (JSON, sem imagem)
curl -s -X POST http://localhost:3000/api/projects \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"titulo":"mutirão de pintura da praça","descricao":"Pintar os bancos e o coreto da praça do bairro","localizacao_texto":"Centro, São José do Rio Preto","latitude":-20.8118,"longitude":-49.3758,"habilidades_necessarias":["pintores"],"recursos_necessarios":["tintas"]}'

# Criar um projeto com imagem (multipart; JPG/PNG/WebP até 5 MB)
curl -s -X POST http://localhost:3000/api/projects \
  -H "Authorization: Bearer $TOKEN" \
  -F 'titulo=mutirão com foto' -F 'descricao=Projeto com imagem' \
  -F 'habilidades_necessarias=["pintores"]' -F 'recursos_necessarios=["tintas"]' \
  -F 'imagem=@foto.jpg;type=image/jpeg'

# Editar o projeto (só o dono; vale para novos matches, quem já participa continua)
curl -s -X PUT http://localhost:3000/api/projects/123 \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"titulo":"revitalizar a cidade — mutirão","descricao":"Nova descrição","habilidades_necessarias":["cozinheiros"],"recursos_necessarios":["panelas","ingredientes"]}'

# Transcrever um áudio gravado (multipart, campo "audio"; webm/ogg/mp4/m4a/wav/mp3 até 10 MB)
# Sem GEMINI_API_KEY responde 503; o áudio é processado em memória e nunca salvo em disco.
curl -s -X POST http://localhost:3000/api/transcrever \
  -H "Authorization: Bearer $TOKEN" -F 'audio=@voz.webm;type=audio/webm'

# Trocar a imagem (só o dono) / remover a imagem
curl -s -X PUT http://localhost:3000/api/projects/123 \
  -H "Authorization: Bearer $TOKEN" -F 'imagem=@outra.jpg;type=image/jpeg'
curl -s -X PUT http://localhost:3000/api/projects/123 \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"imagem_remover":true}'

# Solicitar participação no projeto 102 (como Fernando)
curl -s -X POST http://localhost:3000/api/projects/102/participate \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'

# Aprovar a solicitação (como Marina, dona do 102 — faça login com marina@exemplo.org e use o token dela; o id da participação aparece no detalhe do projeto)
curl -s http://localhost:3000/api/projects/102 -H "Authorization: Bearer $TOKEN_MARINA"
curl -s -X POST http://localhost:3000/api/projects/102/participations/2/approve \
  -H "Authorization: Bearer $TOKEN_MARINA" -H 'Content-Type: application/json' -d '{}'

# Chat do projeto 123 (Fernando é dono; Ana é participante aprovada)
curl -s http://localhost:3000/api/projects/123/messages -H "Authorization: Bearer $TOKEN"
curl -s -X POST http://localhost:3000/api/projects/123/messages \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"conteudo":"Combinado! Sábado às 9h na praça."}'

# Foto no chat (multipart, campo "arquivo"; "conteudo" vira legenda)
curl -s -X POST http://localhost:3000/api/projects/123/messages \
  -H "Authorization: Bearer $TOKEN" \
  -F 'arquivo=@foto.jpg;type=image/jpeg' -F 'conteudo=Foto da praça'

# Mensagem de voz no chat (webm/ogg/mp4/m4a/mp3 até 10 MB; duração até 180s)
curl -s -X POST http://localhost:3000/api/projects/123/messages \
  -H "Authorization: Bearer $TOKEN" \
  -F 'arquivo=@voz.webm;type=audio/webm' -F 'duracao_seg=7'

# Baixar a mídia de uma mensagem (só dono/participantes; sem token 401, fora do projeto 403)
curl -s http://localhost:3000/api/projects/123/messages/5/media \
  -H "Authorization: Bearer $TOKEN" -o midia-baixada

# Registrar uma conquista no projeto 123 (só o dono)
curl -s -X POST http://localhost:3000/api/projects/123/achievements \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"descricao":"Segunda ação: pintura dos bancos concluída."}'

# Denunciar um projeto (anônima)
curl -s -X POST http://localhost:3000/api/reports \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"projeto_id":102,"descricao":"Projeto com informações desatualizadas.","anonima":true}'

# Ver as denúncias do projeto 123 (só o dono)
curl -s http://localhost:3000/api/projects/123/reports -H "Authorization: Bearer $TOKEN"

# Exportar meus dados (LGPD) — inclui classificações CBO, categorias de recursos e metadados das mídias enviadas
curl -s http://localhost:3000/api/lgpd/me/export -H "Authorization: Bearer $TOKEN"

# Classificações CBO do meu perfil
curl -s http://localhost:3000/api/users/me/cbo -H "Authorization: Bearer $TOKEN"

# Confirmar uma classificação (id da lista acima)
curl -s -X PUT http://localhost:3000/api/users/me/cbo/1 \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"confirmado":true}'

# Corrigir uma classificação (origem vira 'manual')
curl -s -X PUT http://localhost:3000/api/users/me/cbo/1 \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"cbo_codigo":"7152-10","cbo_titulo":"Pedreiro"}'

# Saúde da API
curl -s http://localhost:3000/api/health
```

## Estrutura

```
mvp/
  package.json  .env.example  .gitignore  README.md
  db/
    schema.sql   # 9 tabelas + índices
    seed.sql     # 3 usuários, 3 projetos, participação, conquista, chat e denúncia de exemplo
    migration-cbo.sql  # tabela classificacoes_cbo + retropreenchimento (idempotente)
    migration-extracao-match.sql  # imagem do projeto, campo único, CBO do projeto, categorias de recursos, mídia no chat (idempotente)
    migration-texto-original.sql  # colunas do texto original do bloco único (idempotente)
    migration-endereco.sql  # endereço estruturado (endereco_texto, bairro, cidade, uf) de usuários e projetos (idempotente)
  src/
    server.js    # Express + arquivos de public/ + API em /api
    db.js        # pool do PostgreSQL
    auth.js      # middleware JWT
    audit.js     # grava em logs_auditoria
    mailer.js    # nodemailer (ou log, sem SMTP)
    utils/normalize.js  # normalização para o match
    utils/cbo.js        # mapa curado de CBO + gancho de IA + sincronização (usuário e projeto)
    utils/ia.js         # chamada compartilhada ao Gemini (modelo via GEMINI_MODEL, reservas no 404, log de falha; nunca quebra o fluxo)
    utils/extracao.js   # extração de itens de texto livre (IA ou fallback determinístico)
    utils/recursos.js   # taxonomia de categorias de recursos + dicionário pt-BR
    utils/match.js      # pontuação graduada do match (CBO, categoria, palavra-chave)
    utils/panorama.js   # página de rosto: cidade/UF estruturados (texto livre como reserva), panorama e vitrine sem dado pessoal
    utils/endereco.js   # endereço com mapa: parsing do Nominatim, cache/throttle, sanitização e gravação estruturada
    routes/
      auth.js       # cadastro + login (cadastro já classifica as habilidades pela CBO)
      users.js      # perfil + consentimentos + classificações CBO (GET/PUT /me/cbo)
      projects.js   # projetos (+imagem), match graduado, participação, conquistas, chat com mídia privada, denúncias do projeto
      extrair.js    # POST /api/extrair (texto livre -> itens propostos)
      transcrever.js # POST /api/transcrever (áudio gravado -> texto; em memória, nunca salvo)
      lgpd.js       # exportação (CBO, categorias, metadados de mídia) + exclusão (apaga classificações, categorias e arquivos de mídia)
      reports.js    # denúncias
      publico.js    # página de rosto: panorama + vitrine (só leitura agregada)
      endereco.js   # autocomplete e endereço reverso (ponte p/ o Nominatim, limite por IP)
  public/
    index.html  cadastro.html  login.html  projetos.html  projeto.html
    novo-projeto.html  perfil.html  termo-de-uso.html  politica-de-privacidade.html
    style.css  app.js  voz.js  extracao.js  endereco.js (campo de endereço com autocomplete e mapa)
    imagem-padrao.svg  logo.svg (favicon e cabeçalhos)
    vendor/leaflet/  # Leaflet 1.9.4 vendorado (JS+CSS+imagens+LICENSE, sem CDN)
  uploads/     # imagens públicas dos projetos (fora do Git; só .gitkeep)
  midia-chat/  # mídia PRIVADA do chat, nunca servida estaticamente (fora do Git)
  test/
    cbo.test.js       # mapa curado de CBO (node test/cbo.test.js)
    extracao.test.js  # extração fallback + dicionário de categorias
    match.test.js     # pontuação graduada do match
    voz-headless.js   # voz nos campos e na caixa do bloco único, sem navegador (node test/voz-headless.js)
    transcrever.test.js # transcrição e modelos de IA com fetch mockado (503/400/429/502/404)
    panorama.test.js    # página de rosto: localização, panorama e vitrine sem dado pessoal
    endereco.test.js    # endereço com mapa: parsing do Nominatim simulado, sanitização, gravação com/sem migração
```

## Como funciona o match (graduado, 12 dez 2026)

O filtro de proximidade continua o mesmo: projetos a até **1 km** (distância de Haversine em SQL), que a pessoa ainda não participa. Dentro desse raio, cada projeto recebe um **score** somando as correspondências item a item (`src/utils/match.js`), e a lista de recomendados é ordenada por score (depois por distância), sempre com o **motivo legível** citando os itens que casaram — ex.: `Habilidade: pedreiros (CBO 7152-10) · Recurso: tintas (materiais)`.

| Correspondência | Peso |
|---|---|
| Habilidade: código CBO exato | 10 |
| Habilidade: mesma família CBO (4 dígitos) | 6 |
| Habilidade: mesmo subgrupo CBO (3 dígitos) | 3 |
| Habilidade: palavra-chave em comum | 2 |
| Recurso: mesma categoria + palavra em comum | 6 |
| Recurso: palavra em comum | 4 |
| Recurso: só a mesma categoria | 2 |

Detalhes que importam:

- **Cada item conta uma vez:** o pareamento é guloso do maior peso para o menor; uma habilidade da pessoa não casa com dois itens do projeto.
- **Rede de segurança por palavra-chave:** habilidade sem código CBO continua casando por texto normalizado (minúsculas, sem acentos, plural→singular, feminino→masculino). Equivalências curadas atividade↔ocupação ajudam quem escreve a atividade em vez da ocupação: "pintura" casa com "pintores", "alvenaria" com "pedreiros", "culinária" com "cozinheira" — sem classificar ninguém na CBO por isso. Prefixo comum longo também casa ("jardinagem" ~ "jardineiro").
- **Recursos têm categoria:** cada item de recurso (da pessoa e do projeto) guarda uma categoria da taxonomia fixa — `materiais`, `ferramentas_equipamentos`, `espaco`, `transporte`, `financeiro`, `humano_tempo`, `juridico_legal`, `divulgacao_comunicacao`, `outros` — classificada por dicionário de palavras-chave em pt-BR (`src/utils/recursos.js`), com ajuda opcional da IA para o que cair em `outros`. `outros` nunca casa só por categoria.
- **CBO dos dois lados:** as habilidades necessárias do projeto também são classificadas (`classificacoes_cbo_projeto`), pelo mesmo mapa curado e gancho de IA, guardando a origem — sem tela de confirmação obrigatória no projeto.
- Sem o consentimento de localização, a rota de recomendados devolve 403; sem latitude/longitude no perfil, devolve 400. Se a migração nova ainda não tiver rodado, os recomendados caem para o match só por palavra-chave em vez de quebrar.

## Campo único: "O que você sabe e gosta de fazer" (12 dez 2026)

Cadastro e perfil têm **um único campo de lista** no lugar das duas caixas de habilidades e competências. No banco, a lista única mora em `habilidades`; a coluna `competencias` foi mantida por compatibilidade, mas é gravada vazia, e a leitura de perfis antigos junta as competências em habilidades sem duplicar. A API aceita o campo único e também clientes antigos que mandem os dois campos (junta os dois). A classificação CBO vale para a lista única; linhas antigas `origem_lista='competencia'` foram absorvidas pela migração preservando confirmação e correção manual. Os textos de consentimento LGPD não foram alterados.

## Bloco único de habilidades/recursos + extração (12–13 dez 2026)

Cadastro, perfil, novo projeto e edição do projeto têm **um bloco único** por campo (fusão dos dois blocos antigos, pedida pelo Fernando em 13 dez 2026): uma caixa de texto com o botão **🎙 Falar/Gravar à direita**. A pessoa descreve por texto ou por voz — se for voz, o ditado/transcrição cai na caixa — e toca em **✨ Organizar**. O servidor (`POST /api/extrair`) propõe os itens como **chips editáveis/removíveis** (com o código CBO ou a categoria embaixo de cada um), para conferir e ajustar antes de salvar. Digitar item a item continua valendo: um item por linha ou separados por vírgulas, e o Organizar devolve o mesmo conjunto de chips; salvar sem organizar separa a caixa por linha/vírgula (nada se perde).

Ao salvar, guardam-se **as duas coisas**: os itens organizados (listas de sempre + classificações CBO/categorias) e o **texto original** descrito (`habilidades_texto`/`recursos_texto` em `usuarios`; `habilidades_necessarias_texto`/`recursos_necessarios_texto` em `projetos` — ver `db/migration-texto-original.sql`). Ao reabrir perfil/edição, a caixa mostra o texto original salvo e os chips atuais. A API aceita os campos novos (`*_texto`) e continua aceitando clientes antigos só com as listas; sem a migração aplicada, grava só os itens, sem quebrar. O texto original entra na exportação LGPD e é apagado na exclusão/anonimização da conta.

- **Com `GEMINI_API_KEY`:** a IA faz a extração estruturada, com prompt que pede itens limpos e autossuficientes — sem prefixos da fala ("sei", "também sei", "eu consigo"), tecnologias ligadas à habilidade ("programação em Python", "programação em C#", nunca "c#" solto) e verbos completos com complemento ("instalação e configuração de computadores", nunca "sei instalar"). Códigos CBO só são aceitos no formato `9999-99`, como sugestão não confirmada, e o mapa curado tem preferência sobre o código vindo da IA.
- **Sem chave ou com falha:** fallback determinístico separa por vírgulas, ponto e vírgula, quebras de linha e " e " entre itens, remove prefixos comuns da fala ("eu sei", "também sei", "consigo", "precisamos de", "tenho"... — inclusive combinados, como "e também sei"), deduplica, classifica CBO pelo mapa e categoria pelo dicionário. Nunca inventa código.
- **Autenticação:** com token válido a IA pode ser usada; **sem token** (tela de cadastro, antes de a conta existir) só o fallback determinístico responde, para proteger a cota da IA.

## Edição do projeto pelo dono (12 dez 2026)

Na página do projeto, o dono vê o formulário **Editar projeto** (título, descrição, habilidades necessárias e recursos necessários, com o mesmo bloco único de habilidades/recursos da criação) e continua podendo trocar/remover a imagem. A API é o `PUT /api/projects/:id` de sempre — só o dono (403 para os outros), mesmas validações da criação (título e descrição obrigatórios), recalculando `*_norm`, classificações CBO e categorias de recursos. **As alterações valem para novos matches; quem já participa do projeto continua participando** — as participações existentes não são tocadas, e a nota aparece na tela.

## Transcrição de voz gravada (12 dez 2026)

O ditado do navegador só funciona no Chrome/Edge — no Brave, por exemplo, ele falha com erro "network", e no Firefox nem existe. Para não depender de navegador, o botão já nasce **🎙 Gravar** onde o ditado não funciona: a detecção é feita **antes** de apresentar o botão (13 dez 2026, a pedido do Fernando testando no Brave) — Brave detectado via `navigator.brave.isBrave()` ou falha de ditado já observada neste navegador (registro no `localStorage`) nasce direto em "Gravar", sem passar por "Falar" nem por mensagem de não-suporte; enquanto a detecção assíncrona não resolve, o botão fica neutro e desabilitado ("🎙 Preparando…") por um instante. Em navegador desconhecido que falhe ao ditar (erro "network"/"service-not-allowed"), o botão vira **🎙 Gravar**, a falha fica registrada e as próximas visitas já nascem certas. A pessoa grava a voz com o `MediaRecorder`, com contador de tempo e botão **⏹ Parar e transcrever**, e o servidor transcreve com a IA gratuita (`POST /api/transcrever`, timeout de 30s). O texto transcrito entra no campo do mesmo jeito que o ditado (acrescentando; na caixa do bloco único, como texto livre para o Organizar separar). O caminho do Chrome continua como está quando funciona.

- **Limites:** áudio até 10 MB (gravação até 3 minutos, como a mensagem de voz do chat), formatos webm/ogg/mp4/m4a/wav/mp3. Limite simples por IP em memória para proteger a cota gratuita: 10 transcrições/hora anônimo (a tela de cadastro usa antes de a conta existir), 60/hora autenticado — acima disso, 429 com mensagem clara.
- **Sem `GEMINI_API_KEY`:** a rota responde 503 ("transcrição indisponível no momento; tente o ditado do Chrome ou digite") e a tela avisa sem travar nada. Falha da IA: 502 claro, e a digitação continua valendo.
- **Privacidade:** o áudio é processado **em memória e descartado — nunca é salvo em disco** pela plataforma. Mas ele é enviado ao Google para transcrever, e **no plano gratuito o Google pode usar o conteúdo enviado para melhorar os modelos dele** (o mesmo vale para o texto da extração e da classificação CBO). Para o piloto com usuários mapeados e cientes, isso entra na Política de Privacidade e na conversa de apresentação; dado sensível não deve ser ditado nem escrito para a IA.

## Imagem do projeto (12 dez 2026)

Ao criar o projeto dá para enviar **uma imagem** (JPG, PNG ou WebP, até 5 MB), com prévia na tela; o dono pode trocar ou remover depois, na página do projeto. O arquivo fica em `uploads/` com nome aleatório e é servido publicamente em `/uploads/<arquivo>`; sem imagem, aparece um placeholder (`public/imagem-padrao.svg`). A imagem aparece na lista de projetos, nos recomendados e na página do projeto. A validação é por tipo declarado (mimetype) e tamanho — sem checagem de assinatura binária, proporcional ao esqueleto; para produção, considerar essa checagem e uma política de moderação de imagens. A tela orienta a só enviar foto com pessoas se elas concordarem; denúncia continua sendo a rede de segurança.

## Mídia no chat: foto e mensagem de voz (12 dez 2026)

Decisão do Fernando: **imagem e mensagem de voz gravada entram no piloto; vídeo fica para uma próxima etapa.**

- **Foto:** botão "📷 Enviar foto" ao lado do campo de mensagem; a foto é reduzida no navegador (lado maior até ~1600px) antes de enviar, com prévia e legenda opcional. JPG/PNG/WebP até 5 MB. Na conversa, toque amplia.
- **Voz:** botão "🎙 Gravar voz" grava com o `MediaRecorder` do navegador (webm/opus no Chrome; mp4/m4a no Safari), com contador de tempo, limite de **3 minutos e 10 MB**, prévia com player antes de enviar e duração exibida na conversa. Sem suporte do navegador ou sem permissão de microfone, aviso claro em pt-BR e o texto continua funcionando. Sem transcrição nesta etapa. O ditado por voz no campo de texto continua existindo — é outra coisa.
- **Privacidade:** diferente da imagem pública do projeto, a mídia do chat fica em `midia-chat/`, pasta **nunca servida estaticamente**. O arquivo só é entregue por `GET /api/projects/:id/messages/:messageId/media`, com JWT e conferência de ser dono ou participante aprovado: sem login 401, fora do projeto 403, mensagem inexistente/apagada/sem arquivo 404. Apagar a mensagem apaga o arquivo do disco.
- **LGPD:** a exportação inclui os metadados das mídias enviadas (tipo, mime, tamanho, duração); a exclusão de conta apaga os arquivos de mídia da pessoa do disco e limpa os metadados das linhas (a conversa mostra "[mídia removida]"), mantendo a anonimização atual do texto.

## Voz e escuta (incremento de acessibilidade, 10 dez 2026)

`public/voz.js` usa a Web Speech API do próprio navegador (custo zero), com a transcrição no servidor como alternativa quando o ditado do navegador não funciona (ver "Transcrição de voz gravada" acima):

- **🎙 Falar:** botão ao lado dos campos de texto nas telas de cadastro, perfil, novo projeto, edição do projeto, conquista e denúncia. (A caixa de mensagem do chat não tem ditado: lá o único botão de voz é o **🎙 Gravar voz**, que envia mensagem de áudio — decisão do Fernando em 15 dez 2026, para não confundir os dois.) O ditado entra no campo; exige Chrome/Edge e permissão de microfone. Onde o ditado não funciona, o botão já nasce **🎙 Gravar** (detecção antecipada do Brave e registro local de falha — ver "Transcrição de voz gravada" acima) e a voz gravada é transcrita pelo servidor; se isso também falhar, avisa e a digitação continua valendo. O `public/voz.js` é a fonte única de verdade para "pode ditar?" e "pode ouvir?", usada por todas as telas, inclusive a caixa do bloco único.
- **🎙 Falar na caixa do bloco único:** em habilidades/recursos (cadastro, perfil, novo projeto e edição), o botão fica **à direita da caixa** e o ditado entra como texto livre, juntado com espaço — quem separa em itens é o ✨ Organizar. Nos demais campos de lista que existirem (`data-lista="1"`), cada ditado continua virando um **novo item numa nova linha**. Implementado em `public/voz.js` + `public/extracao.js`; teste headless em `test/voz-headless.js` (rode com `node test/voz-headless.js`).
- **🔊 Ouvir:** botão na descrição do projeto, nas conquistas e o **"Ouvir os itens"** do bloco único leem o texto em voz (pt-BR). Se o navegador não tiver voz em português, for o Brave ou já tiver falhado na leitura neste navegador (registro no `localStorage`), o botão nasce **desabilitado** com o rótulo "Ouvir indisponível neste navegador" e a explicação de que funciona no Google Chrome — nada de clicar e nada acontecer (13 dez 2026).

Pensado para os usuários previstos com deficiência visual, deficiência motora e analfabetos funcionais. Testar no navegador do Dell antes do piloto; Safari/Firefox têm suporte parcial ou nulo ao ditado.

## Correções de interface (13 dez 2026)

A partir dos testes no Dell:

- **Chat em aba dedicada:** a página do projeto tem abas **Projeto** (dados, imagem, edição, participantes, conquistas, denúncia) e **Conversa** (chat com texto, foto e voz), grandes e tocáveis no celular, com troca sem recarregar. As mensagens só são buscadas quando a aba Conversa é aberta (e atualizadas a cada abertura). Quem não é dono nem participante aprovado não vê a barra de abas nem a conversa.
- **Cadastro segmentado:** saiu o texto longo de boas-vindas; entrou uma apresentação curta no topo e orientações curtas junto a cada campo, no momento do preenchimento (por que pedimos localização, habilidades e recursos, o que acontece depois). Campos e consentimentos LGPD continuam iguais (o bloco de habilidades/recursos virou bloco único no mesmo dia — ver acima).
- **Bloco único de habilidades/recursos:** fusão dos dois blocos redundantes (lista item a item + "conte do seu jeito") numa caixa só com voz à direita, Organizar e chips, guardando texto original + itens — ver "Bloco único de habilidades/recursos + extração" acima. Exige rodar `db/migration-texto-original.sql` no Dell (idempotente); sem ela, grava só os itens.
- **Imagem do projeto sem confusão:** o card do dono mostra a **imagem atual** em miniatura (ou avisa que o projeto ainda não tem imagem); o campo de arquivo se chama "Trocar por outra imagem" (ou "Enviar uma imagem"), e o botão Remover só aparece quando há imagem.

## Classificação CBO das habilidades (10 dez 2026)

Cada item do campo único "O que você sabe e gosta de fazer" é classificado segundo a CBO (Classificação Brasileira de Ocupações) — e, desde 12 dez 2026, **as habilidades necessárias dos projetos também** (`classificacoes_cbo_projeto`). O match graduado usa esses códigos (exato > família > subgrupo > palavra-chave); ver "Como funciona o match".

Como funciona (`src/utils/cbo.js`, tabela `classificacoes_cbo` — ver `db/migration-cbo.sql`):

1. **Mapa curado (síncrono, sem custo):** na hora do cadastro, de cada salvamento do perfil e da criação/edição de projeto, cada habilidade é procurada num mapa de ocupações comuns em projetos comunitários. Só entram no mapa códigos **confirmados** na CBO 2002 (ver tabela abaixo); itens sem correspondência segura ficam sem código, com origem nula — nunca se inventa um código.
2. **Gancho opcional de IA gratuita:** para os itens sem correspondência no mapa, o servidor pode pedir sugestão ao Google AI Studio (Gemini, plano gratuito) se `GEMINI_API_KEY` estiver no `.env` (crie a chave em https://aistudio.google.com/app/apikey). A chamada tem timeout de 20s (configurável via `GEMINI_TIMEOUT_MS`; em timeout/erro de rede tenta uma vez o modelo de reserva), só aceita códigos no formato `9999-99` e **nunca bloqueia o salvamento**: sem chave ou com falha, o item fica sem classificação e o fluxo segue. A sugestão da IA fica com origem `'ia'` e não confirmada.
3. **No perfil:** cada habilidade mostra o código sugerido (ex.: `CBO 7152-10 · Pedreiro (sugerido pelo mapa)`), com botões **Confirmar** e **Corrigir**. A correção manual vira origem `'manual'` e é preservada nos próximos salvamentos; a confirmação também é preservada. Itens sem código mostram "sem correspondência na CBO" e podem receber um código manual.
4. **LGPD:** as classificações entram na exportação de dados e são apagadas na exclusão da conta, junto com as habilidades.

### Códigos do mapa curado (conferidos em 10 dez 2026)

| Habilidade/competência | Código CBO | Título oficial | Fonte |
|---|---|---|---|
| pedreiro | 7152-10 | Pedreiro | CBO 2002 (MTE), família 7152 — confirmado em edital UFVJM, documento COMARA e tabela salarial |
| pintor, pintor de obras | 7166-10 | Pintor de obras | CBO 2002 (MTE) — confirmado em lei municipal de Nova Friburgo e documento COMARA |
| jardineiro | 6220-10 | Jardineiro | CBO 2002 (MTE) — confirmado em convenção coletiva e lista SINE-JP |
| cozinheiro, cozinheiro geral | 5132-05 | Cozinheiro geral | CBO 2002 (MTE) — confirmado em lei municipal de Nova Friburgo e documento COMARA |
| auxiliar de cozinha | 5135-05 | Auxiliar de cozinha | CBO 2002 (MTE) — confirmado em documento COMARA e lista SINE-JP |
| eletricista | 7156-10 | Eletricista de instalações | CBO 2002 (MTE) — confirmado em lista de cursos SETRE/BA e documento COMARA |
| encanador | 7241-10 | Encanador | CBO 2002 (MTE) — confirmado em convenção coletiva e lista SINE-JP |
| costureira | 7632-10 | Costureiro, em geral | CBO 2002 (MTE) — confirmado em convenção coletiva e lista SINE-JP |
| carpinteiro | 7155-05 | Carpinteiro | CBO 2002 (MTE) — confirmado em convenção coletiva e documento COMARA |
| servente de obras | 7170-20 | Servente de obras | CBO 2002 (MTE) — confirmado em edital COMARA e lista SINE |
| biólogo | 2211-05 | Biólogo | CBO 2002 (MTE) — confirmado em lei municipal de Domingos Martins e manual CNES |
| nutricionista | 2237-10 | Nutricionista | CBO 2002 (MTE) — confirmado em lei municipal de Domingos Martins e manual CNES |

### Ampliação de 13 dez 2026 (artes/eventos e outras ocupações comunitárias)

Motivo: teste real no Dell com as habilidades de um projeto de ação beneficente de Natal ("cantores, atores e dançarinos, canto, atuação como ator, execução musical, realização de serviços gerais… montadores de palco e infraestrutura de som…") — todos os itens saíram sem código no caminho determinístico, porque o mapa só tinha 12 ocupações e só casava o nome exato da ocupação. Entraram as ocupações abaixo (código verificado em fonte que cita a CBO), sinônimos e formas de ação inequívocas e a correspondência por contenção.

| Habilidade/competência | Código CBO | Título oficial | Fonte |
|---|---|---|---|
| cantor(a) | 2627-05 | Músico intérprete cantor | CBO 2002 — tabela CBO reproduzida e CodeSystem BRCBO (saúde.gov.br) |
| ator, atriz | 2625-05 | Ator | CBO 2002 — tabela CBO reproduzida e CodeSystem BRCBO (saúde.gov.br) |
| dançarino(a) | 3761-10 | Dançarino popular | CBO 2002 — tabela CBO reproduzida e lista CBO da Prefeitura de Maringá |
| bailarino(a) | 2628-10 | Bailarino (exceto danças populares) | CBO 2002 — tabela CBO reproduzida e CodeSystem BRCBO |
| músico, instrumentista | 2627-10 | Músico intérprete instrumentista | CBO 2002 — tabela CBO reproduzida e CodeSystem BRCBO |
| professor de dança | 2628-30 | Professor de dança | CBO 2002 — tabela CBO reproduzida |
| cenotécnico, montador de palco | 3742-05 | Cenotécnico | CBO 2002 — plano de carreira UFAM (código CBO do cargo) e ato de credenciamento do Theatro Municipal de SP (técnico cênico) |
| técnico de som, operador de áudio/som | 3741-05 | Técnico em gravação de áudio | CBO 2002, família 3741 (técnicos em áudio) — perfil ocupacional CBO (opera sonorização ao vivo) e convenções coletivas |
| recreador(a) | 3714-10 | Recreador | CBO 2002 — Portaria MTE (arcos ocupacionais) |
| auxiliar de serviços gerais | 5143-25 | Auxiliar de serviços gerais | CBO 2002, família 5143 — convenções coletivas de asseio/conservação (RO) |
| faxineiro(a) | 5143-20 | Faxineiro | CBO 2002 — tábua de conversão CBO 94→2002 (MTE) |
| marceneiro | 7711-05 | Marceneiro | CBO 2002 — Portaria MTE (arcos ocupacionais) |
| serralheiro | 7244-40 | Serralheiro | CBO 2002 — Portaria MTE (arcos ocupacionais) |
| mecânico | 9144-05 | Mecânico de manutenção de automóveis, motocicletas e veículos similares | CBO 2002 — catálogo CONAP (anexo da Portaria MTE) |
| motorista | 7823-05 | Motorista de carro de passeio | CBO 2002 — tabela CBO (nota técnica MS) |
| cuidador(a) de idosos | 5162-10 | Cuidador de idosos | CBO 2002 — tabela CBO da ANS (TUSS-24) e lista de Maringá |
| agente comunitário(a) de saúde | 5151-05 | Agente comunitário de saúde | CBO 2002 — tabela CBO (nota técnica MS) |
| barbeiro | 5161-05 | Barbeiro | CBO 2002 — índice de títulos CBO (MTE) |
| cabeleireiro(a) | 5161-10 | Cabeleireiro | CBO 2002 — índice de títulos CBO (MTE) |
| manicure | 5161-20 | Manicure | CBO 2002 — catálogo CONAP e Portaria MTE (arcos ocupacionais) |
| confeiteiro | 8483-10 | Confeiteiro | CBO 2002 — catálogo CONAP |
| padeiro | 8483-05 | Padeiro | CBO 2002 — catálogo CONAP |
| garçom, garçonete | 5134-05 | Garçom | CBO 2002 — tabela CBO (nota técnica MS) |
| vigilante | 5173-30 | Vigilante | CBO 2002 — catálogo CONAP e dados CAGED/SEADE |
| porteiro | 5174-10 | Porteiro de edifícios | CBO 2002 — tábua de conversão CBO 94→2002 (MTE) e CAGED/SEADE |
| vigia | 5174-20 | Vigia | CBO 2002 — tábua de conversão CBO 94→2002 (MTE) |
| zelador(a) | 5141-20 | Zelador de edifício | CBO 2002 — tábua de conversão CBO 94→2002 (MTE) |

**Sinônimos e formas de ação:** a pessoa descreve o que sabe fazer, não o título da ocupação. Formas inequívocas apontam para a ocupação verificada: "canto"/"cantar" → cantor; "atuação"/"atuar" → ator; "dança"/"dançar" → dançarino popular; "execução musical"/"tocar instrumento" → músico instrumentista; "montagem de palco" → cenotécnico; "infraestrutura de som"/"backstage para som"/"sonorização" → técnico em gravação de áudio; "recreação" → recreador; "serviços gerais" → auxiliar de serviços gerais; "faxina" → faxineiro; "alvenaria" → pedreiro; "pintar parede"/"pintura de parede" → pintor de obras; "jardinagem" → jardineiro; "cozinhar" → cozinheiro geral; "costura"/"costurar" → costureiro; "carpintaria" → carpinteiro; "instalações elétricas" → eletricista; "encanamento" → encanador; "servente" → servente de obras; "marcenaria" → marceneiro; "serralheria" → serralheiro; "cuidar de idosos" → cuidador de idosos; "barbearia" → barbeiro; "cortar cabelo"/"corte de cabelo" → cabeleireiro; "fazer unhas" → manicure; "confeitaria" → confeiteiro; "panificação"/"fazer pão" → padeiro.

**Correspondência por contenção:** se a chave do mapa aparece no item como palavra(s) inteira(s), o item recebe esse código — "vamos precisar também de montadores de palco" → cenotécnico; "realização de serviços gerais" → auxiliar de serviços gerais. Vence a chave mais longa (mais específica: "professor de dança" ganha de "dança"); se duas ocupações diferentes empatarem no maior comprimento, o item é ambíguo e fica sem código. Palavra dentro de outra não casa ("fator" não é "ator"). O prompt da IA (extração e classificação) também pede o CBO mesmo para habilidades descritas como ação, normalizando para a ocupação, e manda ignorar frases de contexto ("além das habilidades já informadas, vamos precisar também de…"); o fallback determinístico remove essas frases feitas antes de separar os itens. O mapa curado continua tendo preferência sobre a sugestão da IA.

**Fora do mapa de propósito:** "professor" sem nível/área (a CBO não tem um código genérico — varia por nível e área, ex.: 2312-10, 2331-20, 2344-10; "professor de dança" entrou porque tem código próprio); "artesão" genérico (a CBO separa por material — cerâmica, madeira, palha… — sem um código único); "animador cultural" (dois códigos possíveis, 3763-05/3763-10); competências ambíguas sozinhas ("pintura" pode ser arte — "pintura de parede" classifica; "culinária", "botânica"); e "fiscal sanitário" (código ambíguo). Esses ficam sem código até que o Fernando revise o mapa ou a IA sugira — e o usuário pode corrigir manualmente no perfil.

**Ainda não implementado (para depois):** a lista completa de ocupações da CBO (hoje só o mapa curado acima). Para testar o mapa sem banco nem rede: `node test/cbo.test.js`; extração e match: `node test/extracao.test.js` e `node test/match.test.js` (ou `npm test` para tudo).

## Página de rosto + identidade visual (13 dez 2026)

Identidade aprovada em `docs/identidade-visual.md` (mockups em
`docs/mockups/`): degradê de verdes nos cabeçalhos, acento âmbar nos
botões principais e no logo (duas mãos sustentando uma casa,
`public/logo.svg`, também favicon), fundo cinza suave e cartões brancos
em todas as telas. Sem fonte externa nem CDN; botões grandes e
contraste AA para texto. Na validação no Dell (13 dez 2026) o verde
dos banners parecia sólido: o degradê ganhou amplitude
(`#128a42 → #0a6b36 → #075c2e` no cabeçalho; até `#064e27` no banner
de boas-vindas), com brilhos e formas decorativas translúcidas só em
CSS (sem imagem externa, sem animação), mantendo o texto branco em
contraste AA sobre a metade mais escura.

Quem não está logado vê a página de rosto: boas-vindas com Criar conta /
Já tenho conta, o dashboard **Panorama hoje** e a vitrine **Acontecendo
no seu bairro** (rolagem automática, pausa ao tocar/passar o mouse,
respeita `prefers-reduced-motion`; tocar num cartão leva a criar conta).
Quem já está logado continua caindo na tela de projetos.

Rotas públicas, só leitura agregada, sem dado pessoal (nenhum nome,
e-mail, telefone ou id sai por elas):

- `GET /api/publico/panorama` — projetos ativos (+ novos na semana),
  pessoas conectadas = usuários ativos (+ novas na semana), conquistas
  do mês e no total, e cidades/estados de projetos e usuários ativos —
  pela cidade/UF estruturados do endereço com mapa quando existirem, e
  pelo texto livre de localização como reserva (cadastros antigos; a
  derivação é conservadora: UF só quando a sigla aparece no fim do
  texto, "São José do Rio Preto/SP"). Números honestos, mesmo pequenos
  no piloto.
- `GET /api/publico/vitrine` — até 12 cartões de propostas (projetos
  ativos recentes) e conquistas recentes, intercalados por data, com
  etiqueta Proposta/Conquista, imagem do projeto (ou a padrão), título,
  detalhe curto e bairro/cidade derivados. O texto da conquista já é
  público na rota de conquistas do projeto; nenhum participante é
  nomeado aqui.

## Endereço com autocomplete e mapa (13 dez 2026)

Pedido do Fernando, emendado logo após a página de rosto: na inclusão do
endereço (cadastro, perfil, novo projeto e edição do projeto), digitar e
ver a lista de locais correspondentes, mostrar o escolhido no mapa,
começar pela localização da pessoa ou pelo mapa do país, e poder
escolher direto no mapa. Componente reutilizável em `public/endereco.js`
(`ativarCampoEndereco`), substituindo os campos antigos de
localização/latitude/longitude digitados à mão.

- **Autocomplete gratuito (OpenStreetMap/Nominatim):** digitar 3+ letras
  (debounce de 600 ms, cache na sessão) busca em
  `GET /api/endereco/buscar?q=...`; o **servidor** faz a ponte com o
  Nominatim (`src/utils/endereco.js`): identificação adequada da
  aplicação no User-Agent, cache de 10 minutos e throttle de
  1 requisição/segundo, como pede a política de uso do serviço público,
  mais limite de 30 consultas/minuto por IP na rota (pública, porque o
  cadastro usa antes do login). Busca restrita ao Brasil, em pt-BR, até
  6 resultados; lista tocável e navegável por teclado (setas, Enter,
  Esc). Escolher preenche endereço, bairro, cidade, UF e o pino.
  **Número do logradouro:** "avenida miguel damha, 2001" (também sem
  vírgula, com "nº" ou número no começo) é detectado no servidor
  (`extrairNumeroLogradouro`): busca primeiro como digitado — se o
  Nominatim devolver o número exato mapeado, ele vence e vem primeiro
  na lista; se não vier nada útil, busca o logradouro sem o número e
  compõe o endereço final com o número digitado
  (`numero_informado`), avisando na tela que o pino está no
  logradouro e pode ser arrastado para o ponto exato. Nome de via com
  número ("Rodovia BR 153", "Rua 15 de Novembro") e CEP não são
  confundidos com número de logradouro.
- **Mapa (Leaflet vendorado):** Leaflet 1.9.4 em `public/vendor/leaflet/`
  (JS, CSS, imagens e LICENSE — sem CDN em tempo de execução). Os
  **tiles vêm do OpenStreetMap** e precisam de internet no navegador da
  pessoa; sem internet, o mapa fica cinza, mas digitar e escolher da
  lista continua funcionando. Pino arrastável e toque/clique para
  posicionar; ao mover, busca o endereço reverso
  (`GET /api/endereco/reverso?lat=...&lng=...`). Estado inicial: ponto
  salvo, ou a localização da pessoa (só se a permissão já tiver sido
  concedida, ou pelo botão "📍 Usar minha localização" — negar não
  bloqueia nada), ou o mapa do Brasil.
- **Nunca trava:** se o Nominatim falhar ou não achar, a pessoa digita o
  endereço livre e/ou marca o ponto no mapa manualmente; sem o Leaflet,
  digitar e escolher da lista basta.
- **Dados estruturados:** `db/migration-endereco.sql` (idempotente)
  acrescenta `endereco_texto`, `bairro`, `cidade` e `uf` a usuários e
  projetos. `localizacao_texto` continua sendo o resumo público
  ("Bairro, Cidade/UF"), derivado do estruturado quando não vem, e
  latitude/longitude seguem alimentando o match por raio de 1 km. Sem a
  migração, tudo funciona gravando só resumo + coordenadas (fallback
  42703, padrão do projeto). O Panorama conta cidades/estados pelo
  estruturado quando existe (texto livre como reserva). Exportação LGPD
  inclui o endereço; a exclusão de conta o apaga.
- **Privacidade:** o endereço exato da pessoa nunca é público — junto ao
  campo vai a orientação "usamos para encontrar projetos perto de você;
  seu endereço exato não aparece para ninguém". Vitrine/panorama só
  bairro/cidade/UF agregados. O endereço exato do projeto só volta para
  o dono (reabrir a edição); lista pública, recomendados e detalhe para
  quem não é dono mostram só o resumo.
- **Configuração:** `NOMINATIM_URL` no `.env` troca o serviço (padrão:
  `https://nominatim.openstreetmap.org`); `NOMINATIM_CONTATO` (opcional)
  entra no User-Agent. **Limite conhecido:** o Nominatim público é um
  serviço compartilhado com política de uso restritiva (1 req/s, sem uso
  pesado/comercial) — adequado ao piloto de custo zero; quando houver
  patrocínio/parceria ou volume, migrar para instância própria do
  Nominatim ou provedor pago é só apontar `NOMINATIM_URL`. Tiles do OSM
  têm política parecida para uso intenso.

## Login com Google (15 dez 2026)

Botão "Entrar com o Google" nas telas de login e cadastro (Google
Identity Services), **opcional**: sem `GOOGLE_CLIENT_ID` no `.env`, o
botão não aparece e o acesso segue por e-mail e senha. Com ele, o
servidor confirma a credencial em `oauth2.googleapis.com/tokeninfo`
(aud, e-mail verificado, expiração) e: conta existente pelo mesmo
e-mail verificado entra e fica vinculada (`usuarios.google_sub`);
conta nova pelo Google exige o aceite do Termo de Uso e nasce sem
senha própria. Migração em `db/migration-google-login.sql` (idempotente);
configuração passo a passo e roteiro de teste em `docs/google-login.md`.
Facebook/Instagram/X seguem fora (exigem cadastro/revisão de cada
provedor).

## Correções dos testes sistêmicos (15 dez 2026, aguardando push/validação no Dell)

A partir dos testes de ponta a ponta do Fernando (novo usuário, match,
pedido, aprovação, conversa nos dois papéis), junto com o login Google
no mesmo push (falta o token dele):

- **Endereço salvo não é mais sobrescrito:** a geolocalização automática
  (permissão já concedida) respondia depois de a tela carregar o endereço
  salvo e trocava pino e textbox pelo endereço da casa. Agora ela desiste
  se já houver endereço definido/interação; o reverso só roda quando o
  pino é movido/clicado ou no botão "Usar minha localização", e preserva
  as coordenadas marcadas. Regressão em `test/endereco-headless.js`.
- **Aprovação/recusa com retorno visual:** botões desabilitam na hora,
  mensagem "<nome> agora faz parte do projeto" (ou recusa), lista de
  participantes recarregada; decidir de novo devolve 409.
- **Chat:** caixa de mensagem multilinha que cresce até 160px (Enter
  envia, Shift+Enter quebra linha) e ações em grade 2 colunas com alvos
  de 48px e Enviar em destaque. Um botão só de voz no chat (decisão
  dele em 15 dez 2026): **🎙 Gravar voz** envia mensagem de áudio; o
  ditado (Falar) saiu da caixa de mensagem (`data-sem-voz="1"`,
  respeitado pelo `voz.js`) e continua nos demais campos.
- **Organizar/CBO:** prompt pede rótulo curto (nome da ocupação, sem
  frases) e sem repetir a mesma ocupação; limpeza determinística +
  fusão por mesmo CBO/texto normalizado nos dois caminhos (IA e
  fallback), mantendo o rótulo mais limpo. Itens antigos já salvos só
  mudam ao reorganizar e salvar de novo.
- **Avisos in-app:** sino com contador no cabeçalho e página
  `notificacoes.html`; pedido de participação avisa o dono,
  aprovação/recusa avisa quem pediu. Tabela `notificacoes`
  (`db/migration-notificacoes.sql`, idempotente); sem a migração, nada
  quebra e nenhum aviso é gravado. Só o destinatário vê os seus;
  entram na exportação LGPD. Sem e-mail/push nesta etapa.
- **"Esqueci minha senha" (só análise, nada implementado):** já existe
  `src/mailer.js` (nodemailer/SMTP opcional; sem SMTP, e-mail vira log —
  é o que acontece hoje nos avisos de participação). Não há rota de
  redefinição nem código de verificação. Caminho de custo zero
  recomendado para o piloto: token de redefinição com validade curta
  enviado pelo SMTP de uma conta gratuita do projeto (ex.: Gmail com
  senha de app) — exige decisão dele sobre a conta/remetente; enquanto
  isso, no piloto com usuários convidados, a recuperação pode ser
  manual pelo responsável. Conta só-Google não tem senha para redefinir.

## O que está fora do MVP (não implementado, de propósito)

Login social (exceto Google, acima), recomendação por IA, multilinguagem, **vídeo no chat** (foto e voz entraram em 12 dez 2026; vídeo é a próxima etapa), transcrição das mensagens de voz do chat (a transcrição que existe é a do ditado gravado nos campos, ver acima), leitura em voz gerada no servidor (o "Ouvir" ainda depende das vozes do navegador), criptografia ponta a ponta, avaliações de comportamento (a tabela existe, sem rotas), dashboards/indicadores, validação por SMS, gerenciamento da execução do projeto e fusão/desmembramento de projetos. Também fora, por enquanto: a lista completa de ocupações da CBO (ver "Classificação CBO das habilidades").

## O que falta para a implantação em nuvem

Resumo do plano do escopo (`../escopo-mvp.md`):

1. **Antes do piloto com usuários reais:** escrever a **Política de Privacidade** (não existe — a página atual é um marcador) e preencher o **e-mail de contato** no Termo de Uso.
2. **Território piloto e primeiros usuários:** definir (São José do Rio Preto? Alguma instituição parceira, como a ASVI?).
3. **Moderação:** definir quem modera as denúncias no dia a dia.
4. **LGPD:** definir o encarregado pelos dados e o canal para o titular exercer seus direitos.
5. **Hospedagem (recomendação: Oracle Cloud Always Free):** uma única VM com Node.js + PostgreSQL + nginx + Let's Encrypt (TLS). Plano B: Neon (banco) + Render (backend). A AWS Free Tier não é "grátis para sempre": são US$ 200 em créditos por 6 meses e depois ~US$ 25–35/mês.
6. **Antes de abrir para usuários reais:** backup automático do banco e HTTPS.
