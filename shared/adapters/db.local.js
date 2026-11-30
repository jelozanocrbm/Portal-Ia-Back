// Persistencia local para desarrollo: un archivo JSON por entidad en .local-data/db/.
// Misma interfaz que db.aws.js, sin AWS ni Docker.
const fs = require("fs");
const path = require("path");
const { ENTITIES } = require("../entities");

const dataDir = () => path.join(process.env.LOCAL_DATA_DIR || path.join(process.cwd(), ".local-data"), "db");
const fileOf = (entity) => path.join(dataDir(), `${entity}.json`);

function load(entity) {
  try {
    return JSON.parse(fs.readFileSync(fileOf(entity), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw e;
  }
}

function save(entity, map) {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(fileOf(entity), JSON.stringify(map, null, 2), "utf8");
}

async function get(entity, id) {
  return load(entity)[id] || null;
}

async function put(entity, item) {
  const map = load(entity);
  map[item[ENTITIES[entity].key]] = item;
  save(entity, map);
  return item;
}

async function remove(entity, id) {
  const map = load(entity);
  delete map[id];
  save(entity, map);
}

async function scanAll(entity) {
  return Object.values(load(entity));
}

async function page(entity, { limit = 20, startKey, type } = {}) {
  const keyName = ENTITIES[entity].key;
  let items = Object.values(load(entity));
  if (type) items = items.filter((i) => i.type === type);
  items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const start = startKey ? items.findIndex((i) => i[keyName] === startKey[keyName]) + 1 : 0;
  const slice = items.slice(start, start + limit);
  const more = start + limit < items.length;
  return { items: slice, lastKey: more ? { [keyName]: slice[slice.length - 1][keyName] } : null };
}

module.exports = { get, put, remove, scanAll, page };
