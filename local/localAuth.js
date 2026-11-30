// Autenticacion SIMULADA solo para desarrollo local (reemplaza a Cognito).
// Nunca se usa en AWS: el servidor local es el unico que importa este archivo.
// Los usuarios viven en shared/adapters/users.local.js (los mismos que gestiona el panel de Usuarios).
const users = require("../shared/adapters/users.local");

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");

/** @returns {Promise<string|null>} token local, o null si las credenciales no coinciden */
async function login(username, password) {
  const u = await users.authenticate(String(username || "").toLowerCase(), password);
  if (!u) return null;
  const claims = { sub: u.username, username: u.username, "cognito:username": u.username, "cognito:groups": u.groups, exp: Date.now() + 8 * 3600 * 1000 };
  return `local.${b64(claims)}.sig`;
}

/** @returns {object|null} claims equivalentes a las de Cognito, o null si el token no es valido */
function verify(authorizationHeader) {
  const token = String(authorizationHeader || "").replace(/^Bearer\s+/i, "");
  const [prefix, payload] = token.split(".");
  if (prefix !== "local" || !payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!claims.exp || claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

module.exports = { login, verify };
