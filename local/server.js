// Servidor HTTP local que emula API Gateway + Cognito para probar el portal sin AWS.
//   npm run dev   ->  http://localhost:3001
// Datos en .local-data/ (se puede borrar para empezar de cero).
process.env.APP_MODE = "local"; // debe fijarse ANTES de cargar los handlers
process.env.SENDER_EMAIL = process.env.SENDER_EMAIL || "noreply@local.test";
process.env.RECIPIENT_EMAIL = process.env.RECIPIENT_EMAIL || "coe-ia@local.test";

const http = require("http");
const fs = require("fs");
const path = require("path");
const routes = require("./routes");
const { login, verify } = require("./localAuth");
const { resolveLocalPath } = require("../shared/adapters/storage.local");

const PORT = Number(process.env.PORT || 3001);
const MAX_BODY = 6 * 1024 * 1024; // mismo limite que API Gateway/Lambda
const CORS = {
  "Access-Control-Allow-Origin": process.env.ALLOWED_ORIGIN || "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS"
};

const compile = (pattern) => new RegExp("^" + pattern.replace(/\{(\w+)\}/g, "(?<$1>[^/]+)") + "/?$");
const compiled = routes.map((r) => ({ ...r, regex: compile(r.path) }));

function match(method, pathname) {
  for (const r of compiled) {
    if (r.method !== method) continue;
    const m = r.regex.exec(pathname);
    if (m) return { route: r, params: m.groups || {} };
  }
  return null;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...CORS, ...headers });
  res.end(body);
}

const sendJson = (res, status, obj) => send(res, status, JSON.stringify(obj), { "Content-Type": "application/json" });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error("Cuerpo demasiado grande"), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const method = req.method;
  if (method === "OPTIONS") return send(res, 204, "");
  if (url.pathname === "/health") return sendJson(res, 200, { ok: true, mode: "local" });

  if (method === "POST" && url.pathname === "/local/login") {
    let creds;
    try { creds = JSON.parse((await readBody(req)) || "{}"); } catch { return sendJson(res, 400, { error: "JSON inválido" }); }
    const token = await login(creds.username, creds.password);
    return token ? sendJson(res, 200, { token }) : sendJson(res, 401, { error: "Usuario o contraseña incorrectos" });
  }

  if (method === "GET" && url.pathname.startsWith("/files/")) {
    const file = resolveLocalPath(decodeURIComponent(url.pathname.slice("/files/".length)));
    if (!file || !fs.existsSync(file)) return sendJson(res, 404, { error: "No encontrado" });
    const type = path.extname(file) === ".pdf" ? "application/pdf" : "application/octet-stream";
    return send(res, 200, fs.readFileSync(file), { "Content-Type": type });
  }

  const found = match(method, url.pathname);
  if (!found) return sendJson(res, 404, { error: "Ruta no encontrada" });

  let claims = null;
  if (found.route.auth) {
    claims = verify(req.headers.authorization);
    if (!claims) return sendJson(res, 401, { message: "Unauthorized" });
  }

  const event = {
    httpMethod: method,
    path: url.pathname,
    pathParameters: found.params,
    queryStringParameters: Object.fromEntries(url.searchParams),
    headers: req.headers,
    body: ["POST", "PUT", "PATCH"].includes(method) ? await readBody(req) : null,
    // API Gateway entrega cognito:groups como texto: "Admin" o "[Admin COE]"
    requestContext: { authorizer: claims ? { claims: { ...claims, "cognito:groups": `[${(claims["cognito:groups"] || []).join(" ")}]` } } : undefined }
  };

  const result = await found.route.handler(event);
  send(res, result.statusCode, result.body ?? "", result.headers || {});
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    sendJson(res, e.status || 500, { error: e.message || "Error interno" });
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Backend local en http://localhost:${PORT}  (datos en ${process.env.LOCAL_DATA_DIR || ".local-data"})`);
    console.log("Usuarios de prueba: admin/admin123, coe/coe123, comite/comite123, usuario/usuario123");
  });
}

module.exports = { server };
