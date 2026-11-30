// Usuarios para desarrollo local (reemplaza a Cognito). Archivo .local-data/db/users.json.
// Las claves se guardan en claro: SOLO para desarrollo, nunca se usa en AWS.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const dataDir = () => path.join(process.env.LOCAL_DATA_DIR || path.join(process.cwd(), ".local-data"), "db");
const file = () => path.join(dataDir(), "users.json");

// Usuarios de prueba iniciales. coe/comite/usuario no son Admin: sirven para probar los 403.
const SEEDS = {
  admin: { password: "admin123", groups: ["Admin"] },
  coe: { password: "coe123", groups: ["COE"] },
  comite: { password: "comite123", groups: ["ComiteTecnico"] },
  usuario: { password: "usuario123", groups: [] }
};

function load() {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const now = new Date().toISOString();
  const map = {};
  for (const [username, s] of Object.entries(SEEDS)) {
    map[username] = { username, email: `${username}@local.test`, enabled: true, status: "CONFIRMED", createdAt: now, ...s };
  }
  save(map);
  return map;
}

function save(map) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(map, null, 2), "utf8");
}

const publicView = ({ password, ...rest }) => rest;
const err = (name, message) => Object.assign(new Error(message), { name });

async function list() {
  return Object.values(load()).map(publicView);
}

async function get(username) {
  const u = load()[username];
  return u ? publicView(u) : null;
}

async function create({ username, email }) {
  const map = load();
  if (map[username]) throw err("UsernameExistsException", "El usuario ya existe");
  const password = crypto.randomBytes(9).toString("base64url") + "aA1!";
  map[username] = { username, email, enabled: true, status: "CONFIRMED", createdAt: new Date().toISOString(), groups: ["Admin"], password };
  save(map);
  console.log(`[local] usuario creado: ${username}  clave temporal: ${password}  (en AWS se envia por correo)`);
  return publicView(map[username]);
}

async function remove(username) {
  const map = load();
  delete map[username];
  save(map);
}

async function setEnabled(username, enabled) {
  const map = load();
  if (!map[username]) throw err("UserNotFoundException", "No existe");
  map[username].enabled = enabled;
  save(map);
}

async function resendInvite(username) {
  console.log(`[local] invitacion reenviada a ${username} (simulado)`);
}

/** Solo local: valida credenciales para el login simulado. */
async function authenticate(username, password) {
  const u = Object.hasOwn(load(), username) ? load()[username] : null;
  return u && u.enabled && u.password === password ? publicView(u) : null;
}

module.exports = { list, get, create, remove, setEnabled, resendInvite, authenticate };
