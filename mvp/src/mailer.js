// Envio de e-mail via SMTP (nodemailer).
// Se o SMTP não estiver configurado, a notificação é apenas registrada em
// log e o fluxo continua — o e-mail nunca bloqueia a ação do usuário.
const nodemailer = require('nodemailer');

let transporter = null;

if (process.env.SMTP_HOST && process.env.SMTP_USER) {
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' },
  });
}

async function enviarEmail({ para, assunto, texto }) {
  if (!transporter) {
    console.log(`[email] SMTP não configurado — e-mail NÃO enviado para ${para}. Assunto: "${assunto}". Texto: ${texto}`);
    return { enviado: false, motivo: 'smtp-nao-configurado' };
  }
  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: para,
      subject: assunto,
      text: texto,
    });
    console.log(`[email] E-mail enviado para ${para}. Assunto: "${assunto}".`);
    return { enviado: true };
  } catch (err) {
    console.error(`[email] Falha ao enviar e-mail para ${para}:`, err.message);
    return { enviado: false, motivo: err.message };
  }
}

module.exports = { enviarEmail };
