# Login com Google — configuração e teste no Dell

Incremento de 15 dez 2026, próximo da sequência aprovada (depois dele:
habilidade/recurso remoto no match e voz do "Ouvir" no servidor).

## Como funciona

- Nas telas **Entrar** e **Criar minha conta** aparece o botão
  "Entrar/Criar conta com o Google" (Google Identity Services).
- O navegador recebe a credencial do Google e o servidor a confirma em
  `oauth2.googleapis.com/tokeninfo` (aud = `GOOGLE_CLIENT_ID`, e-mail
  verificado, token não expirado) antes de qualquer coisa.
- **Conta que já existe** (mesmo e-mail, verificado pelo Google): entra
  direto e o Google fica vinculado a ela. A senha antiga continua valendo.
- **Conta nova pelo Google**: exige o aceite do Termo de Uso marcado na
  tela (mesma regra do cadastro por e-mail). A conta nasce sem senha
  própria (`senha_hash` nula) e depois a pessoa completa o perfil
  (habilidades, endereço) como qualquer usuário.
- **Sem `GOOGLE_CLIENT_ID` no `.env`**: o botão não aparece (na tela fica
  um aviso discreto) e nada muda no acesso por e-mail e senha.
- Conta só-Google tentando entrar com senha recebe orientação clara para
  usar o botão do Google, em vez de "senha inválida".

Não há dependência nova no `package.json` e **não há client secret**
neste fluxo (o ID do cliente não é segredo: ele vai no botão).

## Configurar no Dell (uma vez)

1. **Criar o ID do cliente** (conta Google do projeto):
   - Acesse https://console.cloud.google.com/apis/credentials
   - **+ CRIAR CREDENCIAIS → ID do cliente OAuth 2.0**
   - Tipo: **Aplicativo da Web**
   - Em **Origens JavaScript autorizadas**, cadastre somente:
     - `http://localhost:3000`
     - O Google **não aceita endereço IP** como origem autorizada (o
       campo fica inválido e o botão Criar desabilita) e só aceita
       `http://` para `localhost`. Por isso o acesso pelo IP da rede
       local no celular segue por e-mail e senha durante o piloto; o
       login Google passa a funcionar em qualquer aparelho quando a
       plataforma for hospedada com domínio e HTTPS.
   - Copie o **ID do cliente** (termina em `.apps.googleusercontent.com`).
2. **No `.env` do Dell** (em `~/Projetos/prosperity/mvp`), acrescente:
   ```
   GOOGLE_CLIENT_ID=<cole o ID do cliente>
   ```
   Cuidado para não fotografar/colocar a tela com o `.env` em conversa.
3. **Migração do banco** (uma vez):
   ```
   psql -d prosperidade_mvp -f db/migration-google-login.sql
   ```
   Ela cria `usuarios.google_sub` (único) e permite `senha_hash` nula.
   Sem ela, o botão responde pedindo a migração — o resto da plataforma
   segue normal.
4. **Reiniciar o servidor** (o `.env` só é lido na subida):
   ```
   # Ctrl+C no terminal do servidor e, de novo:
   npm start
   ```
   (ou o comando que você já usa para subir o MVP no Dell).

## Teste sugerido (no Dell; no celular, pelo IP, só e-mail e senha)

1. Abrir **Entrar** — botão do Google visível e clicável.
2. Entrar com a **conta Google que já tem cadastro por e-mail/senha**
   (ex.: a sua conta de teste): deve entrar direto, sem pedir senha,
   e a senha antiga continua funcionando depois.
3. Na aba anônima do navegador, **Criar minha conta** com uma **conta
   Google nova**: marcar o Termo de Uso → o botão do Google aparece →
   entrar → conta criada e logada; completar habilidades/endereço no
   perfil se quiser.
4. **Criar minha conta sem marcar o Termo**: o botão do Google não
   aparece (mesma regra do botão "Criar minha conta").
5. Se algo falhar, me mande o texto do terminal do servidor (sem o
   `.env`) e o erro que apareceu na tela.

## Pendências conhecidas

- A **Política de Privacidade** do piloto deve ser atualizada quando o
  login Google for ao ar (hoje ela nomeia Gemini e OpenStreetMap; falta
  citar o Google como provedor de autenticação). O rascunho atual não
  muda sozinho.
- Origens autorizadas no Google Cloud precisam incluir o endereço final
  quando a plataforma for hospedada (hoje: só `http://localhost:3000`;
  o Google não aceita IP de rede local como origem).
- Facebook/Instagram/X seguem fora: exigem cadastro de aplicativo e
  revisão de cada provedor. O Google foi o primeiro, como combinado.
