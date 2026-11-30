// Archivos: S3 (AWS) o disco (local) segun APP_MODE.
const { isLocalMode } = require("./entities");

module.exports = isLocalMode() ? require("./adapters/storage.local") : require("./adapters/storage.aws");
