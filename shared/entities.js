// Definicion de las "entidades" persistidas. Cada una apunta a una tabla de DynamoDB
// (el nombre llega por variable de entorno que define infra/template.yaml, nunca por .env)
// y a una clave primaria. En modo local se guardan en archivos JSON.
const ENTITIES = Object.freeze({
  faqs: { envTable: "DYNAMODB_FAQS_TABLE", key: "id" },
  submissions: {
    envTable: "DYNAMODB_SUBMISSIONS_TABLE",
    key: "submissionId",
    typeIndex: "type-createdAt-index"
  },
  news: { envTable: "DYNAMODB_NEWS_TABLE", key: "id" }
});

/** true cuando se ejecuta con el servidor local (npm run dev) y no en AWS. */
const isLocalMode = () => process.env.APP_MODE === "local";

module.exports = { ENTITIES, isLocalMode };
