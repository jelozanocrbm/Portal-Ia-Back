// Usuarios en Cognito. Credenciales: rol IAM de la Lambda, acotado al User Pool de este stack.
// El backend NUNCA recibe ni guarda contrasenas: Cognito genera una clave temporal y la envia por correo;
// el usuario la cambia en su primer ingreso.
const {
  CognitoIdentityProviderClient,
  ListUsersCommand,
  AdminGetUserCommand,
  AdminCreateUserCommand,
  AdminAddUserToGroupCommand,
  AdminDeleteUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminUserGlobalSignOutCommand
} = require("@aws-sdk/client-cognito-identity-provider");

const cognito = new CognitoIdentityProviderClient({});
const poolId = () => process.env.USER_POOL_ID;

// Por diseno el User Pool solo contiene administradores (unico grupo: Admin).
const GROUP = "Admin";

const attr = (attrs = [], name) => attrs.find((a) => a.Name === name)?.Value || "";

function normalize(u) {
  return {
    username: u.Username,
    email: attr(u.Attributes || u.UserAttributes, "email"),
    enabled: u.Enabled !== false,
    status: u.UserStatus,
    createdAt: u.UserCreateDate ? new Date(u.UserCreateDate).toISOString() : null,
    groups: [GROUP]
  };
}

async function list() {
  const users = [];
  let token;
  do {
    const res = await cognito.send(new ListUsersCommand({ UserPoolId: poolId(), Limit: 60, PaginationToken: token }));
    users.push(...(res.Users || []).map(normalize));
    token = res.PaginationToken;
  } while (token);
  return users;
}

async function get(username) {
  try {
    return normalize(await cognito.send(new AdminGetUserCommand({ UserPoolId: poolId(), Username: username })));
  } catch (e) {
    if (e.name === "UserNotFoundException") return null;
    throw e;
  }
}

/** Crea el usuario y lo agrega al grupo Admin. Cognito envia la invitacion por correo. */
async function create({ username, email }) {
  const res = await cognito.send(new AdminCreateUserCommand({
    UserPoolId: poolId(),
    Username: username,
    UserAttributes: [
      { Name: "email", Value: email },
      { Name: "email_verified", Value: "true" }
    ],
    DesiredDeliveryMediums: ["EMAIL"]
  }));
  try {
    await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: poolId(), Username: username, GroupName: GROUP }));
  } catch (e) {
    // Sin grupo el usuario no podria usar la API: se revierte para no dejar cuentas a medias.
    await cognito.send(new AdminDeleteUserCommand({ UserPoolId: poolId(), Username: username })).catch(() => {});
    throw e;
  }
  return normalize(res.User);
}

async function remove(username) {
  await cognito.send(new AdminDeleteUserCommand({ UserPoolId: poolId(), Username: username }));
}

/** Deshabilitar tambien revoca los tokens de refresco vigentes (cierre de sesion global). */
async function setEnabled(username, enabled) {
  if (enabled) {
    await cognito.send(new AdminEnableUserCommand({ UserPoolId: poolId(), Username: username }));
    return;
  }
  await cognito.send(new AdminDisableUserCommand({ UserPoolId: poolId(), Username: username }));
  await cognito.send(new AdminUserGlobalSignOutCommand({ UserPoolId: poolId(), Username: username }));
}

/** Reenvia la invitacion (nueva clave temporal) a un usuario que aun no ha ingresado. */
async function resendInvite(username) {
  await cognito.send(new AdminCreateUserCommand({
    UserPoolId: poolId(),
    Username: username,
    MessageAction: "RESEND",
    DesiredDeliveryMediums: ["EMAIL"]
  }));
}

module.exports = { list, get, create, remove, setEnabled, resendInvite };
