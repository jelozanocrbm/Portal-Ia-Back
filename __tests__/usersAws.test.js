// Adaptador de Cognito con el SDK simulado: comprueba que NUNCA se envia una contrasena,
// que se asigna el grupo Admin y que se revierte la cuenta si falla la asignacion.
const { test } = require("node:test");
const assert = require("node:assert");
const Module = require("node:module");

let calls = [];
let failOn = null;
const cmd = (type) => class { constructor(input) { this.input = input; this.__type = type; } };
const stub = {
  CognitoIdentityProviderClient: class {
    async send(c) {
      calls.push(c);
      if (failOn === c.__type) throw Object.assign(new Error("fallo"), { name: "InternalErrorException" });
      if (c.__type === "AdminCreateUser") return { User: { Username: c.input.Username, Attributes: c.input.UserAttributes, Enabled: true, UserStatus: "FORCE_CHANGE_PASSWORD" } };
      if (c.__type === "ListUsers") return { Users: [{ Username: "a", Attributes: [{ Name: "email", Value: "a@b.co" }], Enabled: true, UserStatus: "CONFIRMED" }] };
      return {};
    }
  },
  ListUsersCommand: cmd("ListUsers"),
  AdminGetUserCommand: cmd("AdminGetUser"),
  AdminCreateUserCommand: cmd("AdminCreateUser"),
  AdminAddUserToGroupCommand: cmd("AdminAddUserToGroup"),
  AdminDeleteUserCommand: cmd("AdminDeleteUser"),
  AdminDisableUserCommand: cmd("AdminDisableUser"),
  AdminEnableUserCommand: cmd("AdminEnableUser"),
  AdminUserGlobalSignOutCommand: cmd("AdminUserGlobalSignOut")
};
const originalLoad = Module._load;
Module._load = function (request) {
  if (request === "@aws-sdk/client-cognito-identity-provider") return stub;
  return originalLoad.apply(this, arguments);
};
process.env.USER_POOL_ID = "us-east-1_TEST";
const aws = require("../shared/adapters/users.aws");
Module._load = originalLoad;

const reset = () => { calls = []; failOn = null; };

test("crear: invita por correo, sin contrasena, y agrega al grupo Admin", async () => {
  reset();
  const u = await aws.create({ username: "maria", email: "m@r.co" });
  const create = calls.find((c) => c.__type === "AdminCreateUser").input;
  assert.deepStrictEqual(create.DesiredDeliveryMediums, ["EMAIL"]);
  assert.ok(!("TemporaryPassword" in create), "no debe fijar contrasena");
  assert.strictEqual(create.UserPoolId, "us-east-1_TEST");
  assert.strictEqual(calls.find((c) => c.__type === "AdminAddUserToGroup").input.GroupName, "Admin");
  assert.strictEqual(u.status, "FORCE_CHANGE_PASSWORD");
  assert.deepStrictEqual(u.groups, ["Admin"]);
});

test("crear: si falla el grupo se elimina la cuenta creada", async () => {
  reset();
  failOn = "AdminAddUserToGroup";
  await assert.rejects(() => aws.create({ username: "maria", email: "m@r.co" }));
  assert.ok(calls.some((c) => c.__type === "AdminDeleteUser"));
});

test("deshabilitar revoca las sesiones; habilitar no", async () => {
  reset();
  await aws.setEnabled("maria", false);
  assert.deepStrictEqual(calls.map((c) => c.__type), ["AdminDisableUser", "AdminUserGlobalSignOut"]);
  reset();
  await aws.setEnabled("maria", true);
  assert.deepStrictEqual(calls.map((c) => c.__type), ["AdminEnableUser"]);
});

test("reenviar usa MessageAction RESEND por correo", async () => {
  reset();
  await aws.resendInvite("maria");
  const input = calls[0].input;
  assert.strictEqual(input.MessageAction, "RESEND");
  assert.deepStrictEqual(input.DesiredDeliveryMediums, ["EMAIL"]);
});

test("listar normaliza usuarios de Cognito", async () => {
  reset();
  const all = await aws.list();
  assert.strictEqual(all[0].email, "a@b.co");
  assert.strictEqual(all[0].enabled, true);
});
