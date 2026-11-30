// Correo: SES (AWS) o archivo .eml (local) segun APP_MODE.
const { isLocalMode } = require("./entities");

module.exports = isLocalMode() ? require("./adapters/mailer.local") : require("./adapters/mailer.aws");
