// Correo con SES. Credenciales: rol IAM de la Lambda.
const { SESClient, SendRawEmailCommand } = require("@aws-sdk/client-ses");

const ses = new SESClient({});

async function sendRawEmail(rawBuffer) {
  await ses.send(new SendRawEmailCommand({ RawMessage: { Data: rawBuffer } }));
}

module.exports = { sendRawEmail };
