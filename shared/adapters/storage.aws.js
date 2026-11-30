// Archivos (PDF de solicitudes) en S3. Credenciales: rol IAM de la Lambda.
const { S3Client, PutObjectCommand, GetObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const s3 = new S3Client({});
const bucket = () => process.env.S3_SUBMISSIONS_BUCKET;

async function putObject({ key, body, contentType }) {
  await s3.send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: body, ContentType: contentType }));
}

/** URL temporal (15 min) para descargar el archivo. */
async function getDownloadUrl(key, expiresIn = 900) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn });
}

module.exports = { putObject, getDownloadUrl };
