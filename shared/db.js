// Punto unico de acceso a datos. Elige DynamoDB (AWS) o archivos JSON (local) segun APP_MODE.
const { isLocalMode } = require("./entities");

module.exports = isLocalMode() ? require("./adapters/db.local") : require("./adapters/db.aws");
