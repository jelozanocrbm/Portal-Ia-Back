// Archivos en disco para desarrollo: .local-data/files/. El servidor local los publica en /files/*.
const fs = require("fs");
const path = require("path");

const filesDir = () => path.join(process.env.LOCAL_DATA_DIR || path.join(process.cwd(), ".local-data"), "files");

/** Ruta absoluta segura dentro de filesDir; null si intenta salirse (path traversal). */
function resolveLocalPath(key) {
  const root = path.resolve(filesDir());
  const full = path.resolve(root, key);
  return full.startsWith(root + path.sep) ? full : null;
}

async function putObject({ key, body }) {
  const full = resolveLocalPath(key);
  if (!full) throw new Error("Clave de archivo invalida");
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, body);
}

async function getDownloadUrl(key) {
  const base = process.env.LOCAL_PUBLIC_URL || `http://localhost:${process.env.PORT || 3001}`;
  return `${base}/files/${key.split("/").map(encodeURIComponent).join("/")}`;
}

module.exports = { putObject, getDownloadUrl, resolveLocalPath };
