// Gestion de usuarios administradores. Elige Cognito (AWS) o archivo JSON (local) segun APP_MODE.
const { isLocalMode } = require("./entities");

module.exports = isLocalMode() ? require("./adapters/users.local") : require("./adapters/users.aws");
