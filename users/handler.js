// Lambda: gestion de usuarios administradores (solo grupo Admin, via JWT de Cognito).
// Reglas de seguridad:
//  - El backend nunca maneja contrasenas: Cognito envia una clave temporal por correo.
//  - Nadie puede eliminarse ni deshabilitarse a si mismo.
//  - Siempre debe quedar al menos un administrador activo.
//  - Los errores internos no se devuelven al cliente; cada accion queda en el log de auditoria.
const { ok, created, noContent, badRequest, notFound, response, serverError, parseBody, logInfo, logError } = require("../shared/utils");
const { requireGroups } = require("../shared/auth");
const { isValidEmail } = require("../shared/validation");
const users = require("../shared/users");

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const ADMIN = "Admin";

const toPublic = (u) => ({ username: u.username, email: u.email, enabled: u.enabled, status: u.status, createdAt: u.createdAt });

/** Usuario autenticado que hace la peticion (claim del JWT que valida API Gateway). */
function actorOf(event) {
  const c = event.requestContext?.authorizer?.claims || {};
  return String(c["cognito:username"] || c.username || "").toLowerCase();
}

function targetOf(event) {
  const username = String(event.pathParameters?.username || "").toLowerCase();
  return USERNAME_RE.test(username) ? username : null;
}

/** true si, sin este usuario, no quedaria ningun administrador activo. */
async function leavesNoActiveAdmin(username) {
  const all = await users.list();
  return !all.some((u) => u.enabled && u.username !== username && u.groups.includes(ADMIN));
}

function fail(e) {
  logError("users.handler", e);
  if (e.name === "UsernameExistsException") return response(409, { error: "Ya existe un usuario con ese nombre" });
  if (e.name === "UserNotFoundException") return notFound("Usuario no encontrado");
  if (e.name === "InvalidParameterException") return badRequest("Datos no aceptados por el servicio de usuarios");
  return serverError("No se pudo completar la operación"); // sin detalles internos
}

// GET /admin/users
exports.list = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const all = await users.list();
    return ok(all.map(toPublic).sort((a, b) => String(a.username).localeCompare(String(b.username))));
  } catch (e) { return fail(e); }
};

// POST /admin/users  { username, email }
exports.create = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const body = parseBody(event);
    const username = String(body.username || "").trim().toLowerCase();
    const email = String(body.email || "").trim().toLowerCase();
    if (!USERNAME_RE.test(username)) return badRequest("Usuario inválido: 3 a 64 caracteres (letras, números, punto, guion)");
    if (email.length > 254 || !isValidEmail(email)) return badRequest("Correo inválido");
    const user = await users.create({ username, email });
    logInfo("user.created", { actor: actorOf(event), target: username });
    return created(toPublic(user));
  } catch (e) { return fail(e); }
};

// DELETE /admin/users/{username}
exports.remove = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const username = targetOf(event);
    if (!username) return badRequest("Usuario inválido");
    if (username === actorOf(event)) return badRequest("No puede eliminar su propio usuario");
    const target = await users.get(username);
    if (!target) return notFound("Usuario no encontrado");
    if (target.enabled && (await leavesNoActiveAdmin(username))) return badRequest("Debe quedar al menos un administrador activo");
    await users.remove(username);
    logInfo("user.deleted", { actor: actorOf(event), target: username });
    return noContent();
  } catch (e) { return fail(e); }
};

// PUT /admin/users/{username}/status  { enabled: boolean }
exports.setStatus = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const username = targetOf(event);
    if (!username) return badRequest("Usuario inválido");
    const { enabled } = parseBody(event);
    if (typeof enabled !== "boolean") return badRequest("enabled debe ser true o false");
    const target = await users.get(username);
    if (!target) return notFound("Usuario no encontrado");
    if (!enabled) {
      if (username === actorOf(event)) return badRequest("No puede deshabilitar su propio usuario");
      if (target.enabled && (await leavesNoActiveAdmin(username))) return badRequest("Debe quedar al menos un administrador activo");
    }
    await users.setEnabled(username, enabled);
    logInfo(enabled ? "user.enabled" : "user.disabled", { actor: actorOf(event), target: username });
    return ok({ username, enabled });
  } catch (e) { return fail(e); }
};

// POST /admin/users/{username}/resend — nueva clave temporal para quien aun no ha ingresado
exports.resend = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const username = targetOf(event);
    if (!username) return badRequest("Usuario inválido");
    const target = await users.get(username);
    if (!target) return notFound("Usuario no encontrado");
    if (target.status !== "FORCE_CHANGE_PASSWORD") return badRequest("Solo se puede reenviar a usuarios que aún no han ingresado");
    await users.resendInvite(username);
    logInfo("user.invite_resent", { actor: actorOf(event), target: username });
    return ok({ username });
  } catch (e) { return fail(e); }
};
