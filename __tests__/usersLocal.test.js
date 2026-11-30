// Gestion de usuarios con el servidor local: permisos, validaciones y reglas de seguridad.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "coeia-users-"));
process.env.LOCAL_DATA_DIR = dataDir;
const { server } = require("../local/server");

let base;
before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

async function call(method, url, { body, token } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}
const login = async (u, p) => (await call("POST", "/local/login", { body: { username: u, password: p } })).json?.token;

test("sin token 401; con rol no Admin 403", async () => {
  assert.strictEqual((await call("GET", "/admin/users")).status, 401);
  const coe = await login("coe", "coe123");
  assert.strictEqual((await call("GET", "/admin/users", { token: coe })).status, 403);
  assert.strictEqual((await call("POST", "/admin/users", { token: coe, body: { username: "x.y", email: "a@b.co" } })).status, 403);
});

test("la lista no expone contrasenas", async () => {
  const token = await login("admin", "admin123");
  const res = await call("GET", "/admin/users", { token });
  assert.strictEqual(res.status, 200);
  assert.ok(res.json.length >= 1);
  assert.ok(res.json.every((u) => !("password" in u) && !("groups" in u)));
});

test("crear valida usuario y correo, y rechaza duplicados", async () => {
  const token = await login("admin", "admin123");
  const bad = (b) => call("POST", "/admin/users", { token, body: b });
  assert.strictEqual((await bad({ username: "ab", email: "a@b.co" })).status, 400);
  assert.strictEqual((await bad({ username: "con espacio", email: "a@b.co" })).status, 400);
  assert.strictEqual((await bad({ username: "../hack", email: "a@b.co" })).status, 400);
  assert.strictEqual((await bad({ username: "maria.perez", email: "no-es-correo" })).status, 400);

  const ok = await bad({ username: "Maria.Perez", email: "Maria@Redeban.com" });
  assert.strictEqual(ok.status, 201);
  assert.strictEqual(ok.json.username, "maria.perez"); // normalizado a minusculas
  assert.strictEqual(ok.json.email, "maria@redeban.com");
  assert.strictEqual((await bad({ username: "maria.perez", email: "otra@redeban.com" })).status, 409);
});

const stored = () => JSON.parse(fs.readFileSync(path.join(dataDir, "db", "users.json"), "utf8"));

test("un usuario nuevo puede ingresar con su clave temporal y es administrador", async () => {
  const token = await login("maria.perez", stored()["maria.perez"].password); // en AWS la clave llega por correo
  assert.ok(token);
  assert.strictEqual((await call("GET", "/admin/users", { token })).status, 200);
});

test("nadie puede eliminarse ni deshabilitarse a si mismo", async () => {
  const token = await login("admin", "admin123");
  assert.strictEqual((await call("DELETE", "/admin/users/admin", { token })).status, 400);
  assert.strictEqual((await call("PUT", "/admin/users/admin/status", { token, body: { enabled: false } })).status, 400);
});

test("deshabilitar bloquea el ingreso y habilitar lo restablece", async () => {
  const token = await login("admin", "admin123");
  const temp = stored()["maria.perez"].password;

  assert.strictEqual((await call("PUT", "/admin/users/maria.perez/status", { token, body: { enabled: "no" } })).status, 400);
  assert.strictEqual((await call("PUT", "/admin/users/maria.perez/status", { token, body: { enabled: false } })).status, 200);
  assert.strictEqual(await login("maria.perez", temp), undefined);
  assert.strictEqual((await call("PUT", "/admin/users/maria.perez/status", { token, body: { enabled: true } })).status, 200);
  assert.ok(await login("maria.perez", temp));
});

test("siempre queda al menos un administrador activo", async () => {
  const adminToken = await login("admin", "admin123"); // sesion previa: en local no se revoca al deshabilitar
  await call("POST", "/admin/users", { token: adminToken, body: { username: "carlos.ruiz", email: "carlos@redeban.com" } });
  const carlosToken = await login("carlos.ruiz", stored()["carlos.ruiz"].password);

  // Carlos deja inactivos a los demas administradores (permitido: el sigue activo)
  const others = Object.values(stored()).filter((u) => u.groups.includes("Admin") && u.username !== "carlos.ruiz");
  for (const u of others) {
    assert.strictEqual((await call("PUT", `/admin/users/${u.username}/status`, { token: carlosToken, body: { enabled: false } })).status, 200);
  }

  // Con la sesion previa de admin, intentar deshabilitar o eliminar al unico administrador activo debe fallar
  assert.strictEqual((await call("PUT", "/admin/users/carlos.ruiz/status", { token: adminToken, body: { enabled: false } })).status, 400);
  assert.strictEqual((await call("DELETE", "/admin/users/carlos.ruiz", { token: adminToken })).status, 400);

  // Se restablece el estado
  for (const u of others) await call("PUT", `/admin/users/${u.username}/status`, { token: carlosToken, body: { enabled: true } });
  assert.strictEqual((await call("DELETE", "/admin/users/carlos.ruiz", { token: adminToken })).status, 204);
});

test("eliminar usuario inexistente 404; eliminar existente 204; reenviar a activo 400", async () => {
  const token = await login("admin", "admin123");
  assert.strictEqual((await call("DELETE", "/admin/users/no.existe", { token })).status, 404);
  assert.strictEqual((await call("POST", "/admin/users/maria.perez/resend", { token })).status, 400); // ya activo
  assert.strictEqual((await call("DELETE", "/admin/users/maria.perez", { token })).status, 204);
  assert.strictEqual((await call("DELETE", "/admin/users/BAD%20NAME", { token })).status, 400);
});
