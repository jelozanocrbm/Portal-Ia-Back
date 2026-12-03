// Lambda: FAQs — lectura publica (GET /faqs) y CRUD admin.
const { randomUUID } = require("crypto");
const { ok, created, noContent, badRequest, notFound, serverError, parseBody, logError } = require("../shared/utils");
const { groupByCategory } = require("../shared/transform");
const { requireGroups } = require("../shared/auth");
const db = require("../shared/db");

// GET /faqs (publico) — agrupado por categoria
exports.listPublic = async () => {
  try {
    return ok(groupByCategory(await db.scanAll("faqs")));
  } catch (e) { return wrap(e); }
};

// GET /admin/faqs — igual, incluye todas las entradas
exports.listAdmin = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    return ok(groupByCategory(await db.scanAll("faqs")));
  } catch (e) { return wrap(e); }
};

// POST /admin/faqs
exports.create = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const body = parseBody(event);
    if (!body.category || !body.question || !body.answer) return badRequest("category, question y answer son obligatorios");
    const item = { id: randomUUID(), category: body.category, question: body.question, answer: body.answer, order: body.order ?? 0, updatedAt: new Date().toISOString() };
    await db.put("faqs", item);
    return created(item);
  } catch (e) { return wrap(e); }
};

// PUT /admin/faqs/{id}
exports.update = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const id = event.pathParameters?.id;
    const existing = await db.get("faqs", id);
    if (!existing) return notFound("FAQ no encontrada");
    const body = parseBody(event);
    const item = { ...existing, category: body.category ?? existing.category, question: body.question ?? existing.question, answer: body.answer ?? existing.answer, order: body.order ?? existing.order, updatedAt: new Date().toISOString() };
    await db.put("faqs", item);
    return ok(item);
  } catch (e) { return wrap(e); }
};

// DELETE /admin/faqs/{id}
exports.remove = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    await db.remove("faqs", event.pathParameters?.id);
    return noContent();
  } catch (e) { return wrap(e); }
};

// PUT /admin/faqs/reorder
exports.reorder = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const { orderedIds } = parseBody(event);
    if (!Array.isArray(orderedIds)) return badRequest("orderedIds debe ser un arreglo");
    await Promise.all(orderedIds.map(async (id, index) => {
      const item = await db.get("faqs", id);
      if (item) await db.put("faqs", { ...item, order: index });
    }));
    return noContent();
  } catch (e) { return wrap(e); }
};

function wrap(e) { logError("faqs.handler", e); return serverError(e.message); }
