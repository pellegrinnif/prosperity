# Configurar o envio de e-mail (SMTP) da Plataforma Prosperidade

Objetivo: fazer os avisos da plataforma chegarem de verdade por e-mail
(aprovação/recusa de participação, pedido recebido) e destravar o
"esqueci minha senha". Custo zero, usando a conta do projeto:
`projetoprosperidade6@gmail.com`.

A plataforma já tem o envio pronto (`src/mailer.js`, nodemailer). Sem
configuração, o e-mail vira só uma linha no log do servidor:
`[email] SMTP não configurado — e-mail NÃO enviado...`

## 1. Ativar a verificação em duas etapas na conta do projeto

1. Entrar em https://myaccount.google.com com `projetoprosperidade6@gmail.com`.
2. Menu **Segurança** → **Verificação em duas etapas** → ativar e concluir
   (o Google pede um telefone para confirmar).
   - Sem a verificação em duas etapas, o Google não libera senha de app.

## 2. Gerar a senha de app

1. Ainda em **Segurança**, procurar **Senhas de app**
   (atalho direto: https://myaccount.google.com/apppasswords).
2. Nome do app: `Plataforma Prosperidade` → **Criar**.
3. O Google mostra uma senha de 16 letras, em 4 blocos. Copiar sem os espaços.
   - Essa senha é só para a plataforma enviar e-mail. Não é a senha da conta.
   - **Nunca colar essa senha em chat, e-mail ou captura de tela.**
     Ela vai direto para o `.env` do Dell, no passo seguinte.
   - Se um dia vazar, basta excluir a senha de app nessa mesma página —
     a conta continua segura.

## 3. Configurar o `.env` no Dell

No Dell, em `~/Projetos/prosperity/mvp/.env`, acrescentar (ou completar):

```ini
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=projetoprosperidade6@gmail.com
SMTP_PASS=<a senha de app de 16 letras, sem espaços>
SMTP_FROM=Projeto Prosperidade <projetoprosperidade6@gmail.com>
```

Observações:

- Porta 587 com STARTTLS é o padrão do código (`secure` só na 465).
- O `SMTP_FROM` precisa ser a própria conta (ou um alias dela); o Gmail
  reescreve remetentes que não pertencem à conta.
- Não fotografar o `.env` aberto — a senha de app apareceria na imagem.

## 4. Reiniciar e testar

1. Parar o servidor (Ctrl+C no terminal) e subir de novo: `npm start`
   (o `.env` só é lido na subida).
2. Repetir o teste que gerou o log: como dono, aprovar uma participação
   de um usuário de teste cujo e-mail você controla.
3. No terminal, o log deve mudar para:
   `[email] E-mail enviado para ... Assunto: "Sua participação..."`.
4. Conferir a caixa de entrada (e a pasta de spam na primeira vez).

Se der erro de autenticação (`Invalid login` / `535`): quase sempre é
senha de app com espaços, verificação em duas etapas desativada, ou a
senha normal da conta no lugar da senha de app. Gerar uma senha de app
nova e trocar no `.env` resolve.

## Limites e cuidados

- Gmail gratuito: cerca de 500 e-mails/dia — folgado para o piloto.
- Os avisos por e-mail complementam as notificações dentro da plataforma;
  um não substitui o outro.
- Com o SMTP funcionando, o próximo passo é implementar o
  "esqueci minha senha" (link de redefinição com validade curta).
