// Lambda: procesamiento de solicitudes (negocio y tecnica).
// Flujo: validar -> generar PDF -> guardar archivo -> metadata en base de datos -> email.
// Almacenamiento, base de datos y correo se resuelven en shared/ (AWS o local segun APP_MODE).
const { randomUUID } = require("crypto");
const { ok, created, badRequest, notFound, serverError, parseBody, logInfo, logError } = require("../shared/utils");
const { REQUIRED_BUSINESS, REQUIRED_TECHNICAL, validateRequired, isValidEmail, validateBusinessExtras } = require("../shared/validation");
const { resolveRequester, computeRiskTotal } = require("../shared/transform");
const { buildPdf } = require("../shared/pdf");
const { requireGroups } = require("../shared/auth");
const db = require("../shared/db");
const storage = require("../shared/storage");
const mailer = require("../shared/mailer");

const RECIPIENT = process.env.RECIPIENT_EMAIL;
const SENDER = process.env.SENDER_EMAIL;

function buildRawEmail(subject, bodyText, pdfBuffer, filename) {
  const boundary = "COEIA_BOUNDARY_" + randomUUID();
  const raw = [
    `From: ${SENDER}`,
    `To: ${RECIPIENT}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "",
    bodyText,
    "",
    `--${boundary}`,
    "Content-Type: application/pdf",
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${filename}"`,
    "",
    pdfBuffer.toString("base64"),
    "",
    `--${boundary}--`
  ].join("\r\n");
  return Buffer.from(raw);
}

async function handleSubmission(event, type, requiredFields, title) {
  const payload = parseBody(event);
  const missing = validateRequired(payload, requiredFields);
  if (missing.length) return badRequest(`Faltan campos obligatorios: ${missing.join(", ")}`);

  // El correo solo se valida cuando el formulario lo incluye (el de negocio).
  if (payload.email && !isValidEmail(payload.email)) return badRequest("Correo inválido");

  if (type === "business") {
    const extras = validateBusinessExtras(payload);
    if (extras.length) return badRequest(extras.join("; "));
    // El riesgo total es de solo lectura: se recalcula siempre en servidor.
    payload.riesgoTotal = computeRiskTotal(payload.matrizRiesgos);
  }

  const requesterName = resolveRequester(payload);
  const submissionId = `${type.toUpperCase()}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const s3Key = `submissions/${type}/${createdAt.slice(0, 10)}/${submissionId}.pdf`;

  const pdf = buildPdf(title, payload);
  await storage.putObject({ key: s3Key, body: pdf, contentType: "application/pdf" });
  await db.put("submissions", { submissionId, type, createdAt, s3Key, requesterName, email: payload.email || null, status: "Recibida", data: payload });

  try {
    const raw = buildRawEmail(`[CoeIA] Nueva solicitud ${type} - ${submissionId}`, `Se recibió una nueva solicitud (${type}).\nRadicado: ${submissionId}\nSolicitante: ${requesterName}`, pdf, `${submissionId}.pdf`);
    await mailer.sendRawEmail(raw);
  } catch (e) {
    logError("mailer.sendEmail", e); // no bloquea la respuesta al usuario
  }

  logInfo("submission.created", { submissionId, type });
  return created({ submissionId, type, createdAt });
}

exports.submitBusiness = (event) => handleSubmission(event, "business", REQUIRED_BUSINESS, "Solicitud - Caso de negocio IA").catch(wrap);
exports.submitTechnical = (event) => handleSubmission(event, "technical", REQUIRED_TECHNICAL, "Solicitud - Iniciativa técnica").catch(wrap);

// Admin: listar paginado
exports.listSubmissions = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const qp = event.queryStringParameters || {};
    let startKey;
    if (qp.nextToken) {
      try { startKey = JSON.parse(Buffer.from(qp.nextToken, "base64url").toString("utf8")); }
      catch { return badRequest("nextToken inválido"); }
    }
    const res = await db.page("submissions", { limit: 20, startKey, type: qp.type });
    const items = res.items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const nextToken = res.lastKey ? Buffer.from(JSON.stringify(res.lastKey)).toString("base64url") : null;
    return ok({ items, nextToken, hasMore: !!nextToken });
  } catch (e) { return wrap(e); }
};

exports.getSubmission = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const item = await db.get("submissions", event.pathParameters?.id);
    if (!item) return notFound();
    return ok(item);
  } catch (e) { return wrap(e); }
};

exports.getDownloadUrl = async (event) => {
  const denied = requireGroups(event); if (denied) return denied;
  try {
    const item = await db.get("submissions", event.pathParameters?.id);
    if (!item) return notFound();
    return ok({ url: await storage.getDownloadUrl(item.s3Key) });
  } catch (e) { return wrap(e); }
};

function wrap(e) { logError("submissions.handler", e); return serverError(e.message); }
