// Correo simulado para desarrollo: guarda un .eml en .local-data/emails/ y lo anota en consola.
const fs = require("fs");
const path = require("path");

async function sendRawEmail(rawBuffer) {
  const dir = path.join(process.env.LOCAL_DATA_DIR || path.join(process.cwd(), ".local-data"), "emails");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${Date.now()}.eml`);
  fs.writeFileSync(file, rawBuffer);
  console.log(`[local] correo simulado guardado en ${file}`);
}

module.exports = { sendRawEmail };
