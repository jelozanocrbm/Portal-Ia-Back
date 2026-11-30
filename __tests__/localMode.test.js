// Prueba de integracion del modo local: servidor HTTP real + persistencia en archivos temporales.
// Cubre login, permisos por rol, CRUD de noticias y FAQs, y el flujo completo de una solicitud.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "coeia-"));
process.env.LOCAL_DATA_DIR = dataDir;
process.env.PORT = "0";
const { server } = require("../local/server");

let base;
before(async () => {
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  process.env.LOCAL_PUBLIC_URL = base;
});
after(() => { server.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

async function call(method, url, { body, token } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, text };
}
const login = async (username, password) => (await call("POST", "/local/login", { body: { username, password } })).json?.token;

test("login rechaza credenciales invalidas y entrega token valido", async () => {
  assert.strictEqual((await call("POST", "/local/login", { body: { username: "admin", password: "x" } })).status, 401);
  assert.ok(await login("admin", "admin123"));
});

test("rutas admin exigen token (401) y rol Admin (403)", async () => {
  assert.strictEqual((await call("GET", "/admin/faqs")).status, 401);
  const coe = await login("coe", "coe123");
  assert.strictEqual((await call("POST", "/admin/news", { token: coe, body: { title: "t", body: "b" } })).status, 403);
});

test("CRUD de noticias persiste y ordena por fecha", async () => {
  const token = await login("admin", "admin123");
  const a = await call("POST", "/admin/news", { token, body: { title: "Vieja", body: "x", publishedAt: "2024-01-01T00:00:00Z" } });
  const b = await call("POST", "/admin/news", { token, body: { title: "Nueva", body: "y", publishedAt: "2025-01-01T00:00:00Z", link: "https://redeban.com" } });
  assert.strictEqual(a.status, 201);
  assert.strictEqual((await call("POST", "/admin/news", { token, body: { title: "sin cuerpo" } })).status, 400);
  assert.strictEqual((await call("POST", "/admin/news", { token, body: { title: "t", body: "b", link: "javascript:x" } })).status, 400);

  const list = (await call("GET", "/news")).json;
  assert.deepStrictEqual(list.map((n) => n.title), ["Nueva", "Vieja"]);

  const upd = await call("PUT", `/admin/news/${a.json.id}`, { token, body: { title: "Editada" } });
  assert.strictEqual(upd.json.title, "Editada");
  assert.strictEqual(upd.json.body, "x");
  assert.strictEqual((await call("PUT", "/admin/news/no-existe", { token, body: { title: "z" } })).status, 404);

  assert.strictEqual((await call("DELETE", `/admin/news/${b.json.id}`, { token })).status, 204);
  assert.strictEqual((await call("GET", "/news")).json.length, 1);
});

test("CRUD de FAQs y reorder", async () => {
  const token = await login("admin", "admin123");
  const f1 = (await call("POST", "/admin/faqs", { token, body: { category: "Uso", question: "q1", answer: "a1" } })).json;
  const f2 = (await call("POST", "/admin/faqs", { token, body: { category: "Uso", question: "q2", answer: "a2" } })).json;
  assert.strictEqual((await call("PUT", "/admin/faqs/reorder", { token, body: { orderedIds: [f2.id, f1.id] } })).status, 204);
  const grouped = (await call("GET", "/faqs")).json;
  assert.deepStrictEqual(grouped[0].items.map((i) => i.question), ["q2", "q1"]);
});

test("una solicitud tecnica genera PDF, queda listada y es descargable", async () => {
  const { REQUIRED_TECHNICAL } = require("../shared/validation");
  const body = Object.fromEntries(REQUIRED_TECHNICAL.map((k) => [k, "valor"]));
  const sent = await call("POST", "/submissions/technical", { body });
  assert.strictEqual(sent.status, 201, sent.text);

  const token = await login("admin", "admin123");
  const list = await call("GET", "/admin/submissions?type=technical", { token });
  assert.strictEqual(list.json.items.length, 1);
  const id = list.json.items[0].submissionId;
  assert.strictEqual((await call("GET", `/admin/submissions/${id}`, { token })).status, 200);

  const { url } = (await call("GET", `/admin/submissions/${id}/download`, { token })).json;
  const pdf = await fetch(url);
  assert.strictEqual(pdf.status, 200);
  assert.strictEqual((await pdf.arrayBuffer()).byteLength > 100, true);
  assert.ok(fs.readdirSync(path.join(dataDir, "emails")).length === 1);
});

test("el servidor no sirve archivos fuera de .local-data/files", async () => {
  const res = await fetch(`${base}/files/..%2F..%2Fdb%2Fnews.json`);
  assert.strictEqual(res.status, 404);
});
