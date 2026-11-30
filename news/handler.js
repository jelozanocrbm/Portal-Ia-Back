// Lambda: Noticias — lectura (GET /news) y CRUD admin.
const { randomUUID } = require("crypto");
const { ok, created, noContent, badRequest, notFound, serverError, parseBody, logError } = require("../shared/utils");
const { requireGroups } = require("../shared/auth");
const db = require("../shared/db");

const MAX = { title: 200, summary: 500, body: 20000, link: 500 };

/** Valida y normaliza el cuerpo. Devuelve { error } o { data }. */
function validate(body, { partial = false } = {}) {
  const data = {};
  for (const f of ["title", "summary", "body", "link"]) {
    if (body[f] === undefined) continue;
    if (typeof body[f] !== "string") return { error: `${f} debe ser texto` };
    const v = body[f].trim();
    if (v.length > MAX[f]) return { error: `${f} supera ${MAX[f]} caracteres` };
    data[f] = v;
  }
  if (!partial && (!data.title || !data.body)) return { error: "title y body son obligatorios" };
  if (partial && (data.title === "" || data.body === "")) return { error: "title y body no pueden quedar vacios" };
  if (data.link && !/^https?:\/\//i.test(data.link)) return { error: "link debe iniciar con http:// o https://" };
  if (body.publishedAt !== undefined) {
    if (Number.isNaN(Date.parse(body.publishedAt))) return { error: "publishedAt no es una fecha valida" };
    data.publishedAt = new Date(body.publishedAt).toISOString();
  }
  return { data };
}

const newestFirst = (items) => [...items].sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)));

// GET /news — mas recientes primero
exports.list = async () => {
  try {
    return ok(newestFirst(await db.scanAll("news")));
  } catch (e) { return wrap(e); }
};

// POST /admin/news
exports.create = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const { error, data } = validate(parseBody(event));
    if (error) return badRequest(error);
    const now = new Date().toISOString();
    const item = { summary: "", link: "", publishedAt: now, ...data, id: randomUUID(), createdAt: now, updatedAt: now };
    await db.put("news", item);
    return created(item);
  } catch (e) { return wrap(e); }
};

// PUT /admin/news/{id}
exports.update = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const existing = await db.get("news", event.pathParameters?.id);
    if (!existing) return notFound("Noticia no encontrada");
    const { error, data } = validate(parseBody(event), { partial: true });
    if (error) return badRequest(error);
    const item = { ...existing, ...data, updatedAt: new Date().toISOString() };
    await db.put("news", item);
    return ok(item);
  } catch (e) { return wrap(e); }
};

// DELETE /admin/news/{id}
exports.remove = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    await db.remove("news", event.pathParameters?.id);
    return noContent();
  } catch (e) { return wrap(e); }
};

function wrap(e) { logError("news.handler", e); return serverError(e.message); }
