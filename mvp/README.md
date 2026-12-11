# MVP — Plataforma Prosperidade

Reconstrução do MVP da Plataforma Prosperidade: conecta pessoas, habilidades e projetos na mesma região (raio de até 1 km), com match por regra (sem IA), chat de texto, conquistas, denúncias e o básico da LGPD — tudo em português.

> **Verificado em 10 dez 2026:** o schema e o seed foram executados em PostgreSQL 17 nesta VM e o smoke test das rotas passou (cadastro, login, recomendados com match por regra e raio de 1 km, criar projeto, solicitar/aprovar participação, chat, conquistas, denúncia anônima, exportação LGPD, revogação de consentimento e exclusão com anonimização). Na máquina do Fernando (Ubuntu 20.04, PostgreSQL 14+) basta repetir o passo a passo abaixo — o SQL usa apenas recursos presentes do PostgreSQL 14 em diante.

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

`GEMINI_API_KEY` é opcional: sem ela, a classificação CBO usa só o mapa curado; com ela (chave gratuita do Google AI Studio), a IA sugere códigos para as habilidades sem correspondência no mapa. Sem chave ou com falha na chamada, nada quebra — o item fica sem classificação. Veja "Classificação CBO das habilidades" abaixo.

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
  -d '{"nome":"Teste Silva","email":"teste@exemplo.org","senha":"senha123","localizacao_texto":"Centro, São José do Rio Preto","latitude":-20.8115,"longitude":-49.3755,"habilidades":["pintor"],"competencias":["pintura"],"recursos":["pincéis"],"consentimentos":{"termo_uso":true,"localizacao":true,"match_automatizado":true,"emails_notificacoes":true,"compartilhamento_terceiros":false}}'

# Login com o usuário de exemplo Fernando
TOKEN=$(curl -s -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"fernando@projetoprosperidade.org","senha":"prosperidade123"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
echo $TOKEN

# Projetos recomendados (Fernando deve ver o projeto 123, a menos de 1 km, com o motivo "pintor, pedreiro")
curl -s http://localhost:3000/api/projects/recommended -H "Authorization: Bearer $TOKEN"

# Lista pública de projetos
curl -s "http://localhost:3000/api/projects?q=horta"

# Criar um projeto
curl -s -X POST http://localhost:3000/api/projects \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"titulo":"mutirão de pintura da praça","descricao":"Pintar os bancos e o coreto da praça do bairro","localizacao_texto":"Centro, São José do Rio Preto","latitude":-20.8118,"longitude":-49.3758,"habilidades_necessarias":["pintores"],"recursos_necessarios":["tintas"]}'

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

# Exportar meus dados (LGPD) — inclui as classificações CBO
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
  src/
    server.js    # Express + arquivos de public/ + API em /api
    db.js        # pool do PostgreSQL
    auth.js      # middleware JWT
    audit.js     # grava em logs_auditoria
    mailer.js    # nodemailer (ou log, sem SMTP)
    utils/normalize.js  # normalização para o match
    utils/cbo.js        # mapa curado de CBO + gancho de IA + sincronização
    routes/
      auth.js       # cadastro + login (cadastro já classifica as habilidades pela CBO)
      users.js      # perfil + consentimentos + classificações CBO (GET/PUT /me/cbo)
      projects.js   # projetos, match, participação, conquistas, chat, denúncias do projeto
      lgpd.js       # exportação (inclui classificações CBO) + exclusão (apaga as classificações)
      reports.js    # denúncias
  public/
    index.html  cadastro.html  login.html  projetos.html  projeto.html
    novo-projeto.html  perfil.html  termo-de-uso.html  politica-de-privacidade.html
    style.css  app.js  voz.js
  test/
    cbo.test.js       # mapa curado de CBO (node test/cbo.test.js)
    voz-headless.js   # voz nos campos de lista, sem navegador (node test/voz-headless.js)
```

## Como funciona o match

Na escrita (cadastro, perfil, projeto), habilidades e recursos são normalizados (`src/utils/normalize.js`): minúsculas, sem acentos, plural vira singular, terminação "re" perde o "e" final e palavra única terminada em "a" vira "o" (ex.: "pintores" → "pintor", "jardineira" → "jardineiro"). O match usa as colunas `*_norm` com o operador `&&` do PostgreSQL e a distância de Haversine em SQL (raio de 1 km, Terra de 6371 km). Sem o consentimento de localização, a rota de recomendados devolve 403; sem latitude/longitude no perfil, devolve 400.

## Voz e escuta (incremento de acessibilidade, 10 dez 2026)

`public/voz.js` usa a Web Speech API do próprio navegador (custo zero, sem servidor de transcrição):

- **🎙 Falar:** botão ao lado dos campos de texto nas telas de cadastro, perfil, novo projeto, conquista, chat e denúncia. O ditado entra no campo; exige Chrome/Edge e permissão de microfone. Em navegador sem suporte, avisa e a digitação continua valendo.
- **🎙 Falar item:** nos campos de lista — habilidades, competências e recursos (cadastro e perfil) e habilidades/recursos necessários (novo projeto) — cada ditado acrescenta um **novo item numa nova linha**, em vez de colar o texto no meio do item anterior. Se o usuário ditar "pedreiro, pintor", viram duas linhas. Implementado em `public/voz.js` (campos marcados com `data-lista="1"`); teste headless em `test/voz-headless.js` (rode com `node test/voz-headless.js`).
- **🔊 Ouvir:** botão na descrição do projeto e nas conquistas lê o texto em voz (pt-BR).

Pensado para os usuários previstos com deficiência visual, deficiência motora e analfabetos funcionais. Testar no navegador do Dell antes do piloto; Safari/Firefox têm suporte parcial ou nulo ao ditado.

## Classificação CBO das habilidades (10 dez 2026)

Cada habilidade/competência informada pelo usuário é classificada segundo a CBO (Classificação Brasileira de Ocupações), para **futuras análises de match** com as habilidades/competências e/ou recursos necessários aos projetos. **O match continua por regra de texto** (colunas `*_norm`) — a CBO só é guardada para análise futura; nada no match usa a CBO hoje.

Como funciona (`src/utils/cbo.js`, tabela `classificacoes_cbo` — ver `db/migration-cbo.sql`):

1. **Mapa curado (síncrono, sem custo):** na hora do cadastro e de cada salvamento do perfil, cada habilidade/competência é procurada num mapa de ocupações comuns em projetos comunitários. Só entram no mapa códigos **confirmados** na CBO 2002 (ver tabela abaixo); itens sem correspondência segura ficam sem código, com origem nula — nunca se inventa um código.
2. **Gancho opcional de IA gratuita:** para os itens sem correspondência no mapa, o servidor pode pedir sugestão ao Google AI Studio (Gemini, plano gratuito) se `GEMINI_API_KEY` estiver no `.env` (crie a chave em https://aistudio.google.com/app/apikey). A chamada tem timeout de 8s, só aceita códigos no formato `9999-99` e **nunca bloqueia o salvamento**: sem chave ou com falha, o item fica sem classificação e o fluxo segue. A sugestão da IA fica com origem `'ia'` e não confirmada.
3. **No perfil:** cada habilidade/competência mostra o código sugerido (ex.: `CBO 7152-10 · Pedreiro (sugerido pelo mapa)`), com botões **Confirmar** e **Corrigir**. A correção manual vira origem `'manual'` e é preservada nos próximos salvamentos; a confirmação também é preservada. Itens sem código mostram "sem correspondência na CBO" e podem receber um código manual.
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

**Fora do mapa de propósito:** "professor" (a CBO não tem um código genérico — varia por nível e área, ex.: 2312-10, 2331-20, 2344-10); competências que não são ocupações ("pintura", "alvenaria", "culinária", "botânica"); e "fiscal sanitário" (código ambíguo). Esses ficam sem código até que o Fernando revise o mapa ou a IA sugira — e o usuário pode corrigir manualmente no perfil.

**Ainda não implementado (para depois):** a lista completa de ocupações da CBO (hoje só o mapa curado acima); a classificação das habilidades/recursos **necessários aos projetos** (hoje só as do usuário); e o match por CBO (o match continua por texto). Para testar o mapa sem banco nem rede: `node test/cbo.test.js`.

## O que está fora do MVP (não implementado, de propósito)

Login social, recomendação por IA, multilinguagem, áudio/vídeo/imagens no chat, criptografia ponta a ponta, avaliações de comportamento (a tabela existe, sem rotas), dashboards/indicadores, validação por SMS, gerenciamento da execução do projeto e fusão/desmembramento de projetos. Também fora, por enquanto: o match por CBO e a classificação CBO das necessidades dos projetos (ver "Classificação CBO das habilidades").

## O que falta para a implantação em nuvem

Resumo do plano do escopo (`../escopo-mvp.md`):

1. **Antes do piloto com usuários reais:** escrever a **Política de Privacidade** (não existe — a página atual é um marcador) e preencher o **e-mail de contato** no Termo de Uso.
2. **Território piloto e primeiros usuários:** definir (São José do Rio Preto? Alguma instituição parceira, como a ASVI?).
3. **Moderação:** definir quem modera as denúncias no dia a dia.
4. **LGPD:** definir o encarregado pelos dados e o canal para o titular exercer seus direitos.
5. **Hospedagem (recomendação: Oracle Cloud Always Free):** uma única VM com Node.js + PostgreSQL + nginx + Let's Encrypt (TLS). Plano B: Neon (banco) + Render (backend). A AWS Free Tier não é "grátis para sempre": são US$ 200 em créditos por 6 meses e depois ~US$ 25–35/mês.
6. **Antes de abrir para usuários reais:** backup automático do banco e HTTPS.
