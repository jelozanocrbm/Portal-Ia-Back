# CoeIA Portal — Backend

Backend serverless del portal de gobierno de IA de Redeban (AWS SAM):
API Gateway + Lambda (Node 24) + DynamoDB + S3 + SES + Cognito. También define el hosting de la SPA
(S3 + CloudFront), que se publica desde el repo del frontend.

**No hay `.env` ni claves.** En AWS la configuración la inyecta `infra/template.yaml` como variables de
las Lambdas y los permisos vienen de roles IAM. Los despliegues desde GitHub usan OIDC (sin Access Keys).

## Estructura

```
admin/catalogHandler.js     Excel (S3) -> JSON del catálogo de agentes
faqs/handler.js             GET /faqs + CRUD admin
news/handler.js             GET /news + CRUD admin
users/handler.js            Usuarios administradores (Cognito): crear, listar, deshabilitar, eliminar
submissions/handler.js      Solicitudes: PDF -> archivo, metadata -> base de datos, email
shared/                     utils, auth, validation, transform, pdf
shared/db.js, storage.js, mailer.js   Fachadas: eligen AWS o local según APP_MODE
shared/users.js             Usuarios: Cognito (AWS) o archivo (local)
shared/adapters/            *.aws.js (DynamoDB, S3, SES, Cognito) y *.local.js (archivos en disco)
local/                      Servidor local (emula API Gateway + Cognito)
infra/template.yaml         Aplicación (AWS SAM)
infra/github-oidc.yaml      Roles para GitHub Actions (se despliega una sola vez)
scripts/bootstrap-admin.sh   Primer administrador (lo usa el workflow); los demas se crean en el panel
scripts/create-user.sh      Alta de un administrador por consola (alternativa)
.github/workflows/          Despliegue automático
docs/DESPLIEGUE-AWS.md      Guía paso a paso
```

## Probar en local (sin AWS, sin Docker)

```
npm install
npm run dev        # http://localhost:3001
npm test
```

Los datos quedan en `.local-data/` (bórrelo para empezar de cero). Usuarios de prueba:
`admin/admin123` (Admin). `coe`, `comite` y `usuario` existen para probar el 403 (no son Admin).
Los correos se guardan como `.eml` en `.local-data/emails/` y los PDF en `.local-data/files/`.
Para usarlo con el frontend, vea su README.

## Despliegue

Ver [docs/DESPLIEGUE-AWS.md](docs/DESPLIEGUE-AWS.md).

## Contrato con el frontend

Outputs del stack usados por el despliegue del frontend (genera `config.json`):

| Output | Clave en `config.json` |
|---|---|
| `ApiBaseUrl` | `apiBaseUrl` |
| `UserPoolId` | `cognitoUserPoolId` |
| `UserPoolClientId` | `cognitoClientId` |
| `WebBucketName`, `CloudFrontDistributionId`, `CloudFrontUrl` | usados por el workflow del front |

Rutas de la API:

- Públicas: `GET /faqs`, `GET /news`, `POST /submissions/business`, `POST /submissions/technical`
- Admin (JWT de Cognito + grupo `Admin`; el User Pool es solo para administradores): `/admin/faqs[/{id}|/reorder]`, `/admin/news[/{id}]`, `/admin/users[/{username}|/{username}/status|/{username}/resend]`,
  `/admin/submissions[/{id}|/{id}/download]`

Si agrega una ruta, actualice **tres** lugares: `infra/template.yaml`, `local/routes.js` y los servicios
del frontend (`src/services/*`).

El catálogo de agentes lo genera `catalogHandler.js` al subir un `.xlsx` al bucket
`redeban-agents-catalog-<cuenta>`; escribe `data/agents-catalog.json` en el bucket web.
Columnas del Excel: `Nombre`, `Categoria`, `Descripcion`, `UsoPermitido`.
