# Despliegue en AWS con GitHub, paso a paso

El código vive en dos repos de GitHub. Cada push a `main` despliega ese repo en AWS con GitHub Actions.
Todo lo que usa el portal (usuarios, noticias, FAQs, solicitudes, PDF, catálogo) se guarda en AWS.
No hay claves ni `.env` en ningún lado.

## 0. Arquitectura (us-east-1)

```
Empleados (portal público) ──HTTPS──► CloudFront ──OAC──► S3 privado (frontend Vue SPA)
Admin CoE ───────────────────────────┘                          ▲
   │  SPA en el navegador, JSON/HTTPS, JWT solo en /admin/*     │ publica data/agents-catalog.json
   ▼                                                            │
API Gateway REST (stage prod, CORS) ──► Lambda Solicitudes ──► DynamoDB redeban-form-submissions
   │  Autorizador Cognito en /admin/*        (genera PDF)  ──► S3 PDFs (privado, SSE-S3)
   │                                                       ──► SES (correo con PDF al CoE)
   ├──► Lambda FAQs ──► DynamoDB redeban-faqs
   ├──► Lambda Noticias ──► DynamoDB redeban-news                       (*)
   └──► Lambda Usuarios ──► Cognito (crear / listar / deshabilitar / eliminar administradores)   (*)
Admin CoE ──► Cognito User Pool (solo administradores, grupo Admin)
CoE sube .xlsx ──► S3 carga del catálogo ──evento ObjectCreated──► Lambda Catálogo (processCatalog)
```

(*) Noticias y Usuarios no figuran en el diagrama original; se agregaron para que el portal guarde noticias
y para crear usuarios con el sistema ya desplegado.

| Qué se guarda | Dónde |
|---|---|
| Usuarios y contraseñas | Cognito (las contraseñas nunca pasan por el backend) |
| Noticias, FAQs, solicitudes | DynamoDB `redeban-news`, `redeban-faqs`, `redeban-form-submissions` |
| PDF de solicitudes | S3 `redeban-submissions-<cuenta>` (privado, SSE-S3) |
| Frontend | S3 `redeban-gobierno-ia-web-<cuenta>` + CloudFront |
| Catálogo de agentes | `data/agents-catalog.json` en el bucket del frontend (se genera desde un Excel) |

## 1. Quién ve qué

| Qué | Quién |
|---|---|
| Inicio, formularios, noticias, FAQs, agentes aprobados | Cualquier empleado, sin iniciar sesión |
| Administración (FAQs, noticias, usuarios, solicitudes) | Solo administradores: JWT de Cognito y grupo `Admin` |

## 2. Seguridad incluida

| Medida | Dónde |
|---|---|
| Sin Access Keys: GitHub se autentica con OIDC y solo desde la rama `main` | `infra/github-oidc.yaml` |
| Usuarios creados solo por administradores; Cognito envía una clave temporal (vence en 3 días) que debe cambiarse al primer ingreso | `template.yaml`, `AdminLogin.vue` |
| El backend nunca recibe ni guarda contraseñas | `shared/adapters/users.aws.js` |
| Contraseñas de 12+ caracteres con mayúscula, minúscula, número y símbolo | `PasswordPolicy` |
| Solo autenticación SRP; no revela si un usuario existe; sesión máxima de 12 horas | `AdminUserPoolClient` |
| Nadie puede eliminarse ni deshabilitarse a sí mismo; siempre queda un administrador activo | `users/handler.js` |
| Deshabilitar un usuario revoca sus sesiones de refresco | `users.aws.js` (global sign-out) |
| Cada Lambda de usuarios tiene permisos IAM mínimos, solo sobre este User Pool | `template.yaml` |
| Protección contra borrado del User Pool, las tablas y el bucket de PDF | `DeletionProtection` / `Retain` |
| Recuperación a un punto en el tiempo en DynamoDB | `PointInTimeRecovery` |
| Límite de 25 peticiones/s por ruta en la API pública | `MethodSettings` |
| Cabeceras HSTS, nosniff, X-Frame-Options y Referrer-Policy en CloudFront | `ResponseHeadersPolicyId` |
| CORS limitado al dominio de CloudFront | `AllowedOrigin` |
| Registro de auditoría de altas, bajas y cambios de usuarios (quién y a quién) | CloudWatch Logs |

## 3. Requisitos

- Cuenta AWS con un usuario administrador (solo para el paso 4).
- Cuenta de GitHub con permiso para crear repos y configurar Actions.
- Correos: remitente (`SENDER_EMAIL`), destinatario del CoE (`RECIPIENT_EMAIL`) y el de la primera persona administradora
  (`ADMIN_EMAIL`). Debe poder abrir los tres buzones.
- Región **us-east-1** (arriba a la derecha en la consola).

## 4. Pasos

### Paso 1. Subir los repos a GitHub
Dos repos, `Portal-Ia-Back` y `Portal-Ia-Front`, con la rama **main**. Deben incluir `vendor/` (back), `package-lock.json` y
`.github/workflows/`. No suba `node_modules`, `.local-data` ni `dist` (ya están en `.gitignore`).

Proteja `main` en cada repo (Settings → Branches → Add rule): "Require a pull request before merging".
Quien pueda escribir en `main` despliega a producción.

### Paso 2. Probar en local (opcional)
```
cd Portal-Ia-Back  ;  npm install  ;  npm test  ;  npm run dev
cd Portal-Ia-Front ;  npm install  ;  npm run dev
```
`http://localhost:5173` → "Acceso administradores" → `admin / admin123`. En local, Administración → Usuarios funciona
y la clave temporal del usuario nuevo aparece en la terminal del backend.

### Paso 3. Crear el acceso de GitHub a AWS (una sola vez)
1. En la consola de AWS (us-east-1) abra **CloudShell** (`>_`).
2. **Actions → Upload file** y suba `Portal-Ia-Back/infra/github-oidc.yaml`.
3. Ejecute, cambiando `<ORG>`:
```
aws cloudformation deploy \
  --template-file github-oidc.yaml \
  --stack-name coeia-github-oidc \
  --capabilities CAPABILITY_NAMED_IAM \
  --region us-east-1 \
  --parameter-overrides GitHubOrg=<ORG> BackendRepo=Portal-Ia-Back FrontendRepo=Portal-Ia-Front
```
4. Copie los dos roles:
```
aws cloudformation describe-stacks --stack-name coeia-github-oidc --region us-east-1 --query "Stacks[0].Outputs" --output table
```
Si falla con "provider already exists", agregue `ExistingOidcProviderArn=<arn>` (IAM → Identity providers).

### Paso 4. Variables en GitHub
En cada repo: Settings → Secrets and variables → Actions → pestaña **Variables** → New repository variable.
Son variables, no secretos: no contienen claves.

**Portal-Ia-Back**

| Variable | Valor |
|---|---|
| `AWS_DEPLOY_ROLE_ARN` | `BackendDeployRoleArn` del paso 3 |
| `AWS_REGION` | `us-east-1` |
| `SENDER_EMAIL` | correo remitente |
| `RECIPIENT_EMAIL` | correo del CoE |
| `ADMIN_USERNAME` | usuario del primer administrador, por ejemplo `admin.coe` |
| `ADMIN_EMAIL` | correo del primer administrador |

**Portal-Ia-Front**

| Variable | Valor |
|---|---|
| `AWS_DEPLOY_ROLE_ARN` | `FrontendDeployRoleArn` del paso 3 |
| `AWS_REGION` | `us-east-1` |

### Paso 5. Desplegar el backend
1. Repo `Portal-Ia-Back` → Actions → **Deploy backend** → Run workflow (o push a `main`). Tarda de 5 a 10 minutos la primera vez.
2. El workflow prueba, valida, construye y despliega el stack (crea todo el diagrama), y al final crea el primer
   administrador **solo si el User Pool está vacío**.
3. Cognito envía la clave temporal a `ADMIN_EMAIL`. Si no llega, revise correo no deseado.

### Paso 6. Verificar los correos en SES
En CloudShell:
```
aws ses verify-email-identity --email-address <SENDER_EMAIL> --region us-east-1
aws ses verify-email-identity --email-address <RECIPIENT_EMAIL> --region us-east-1
```
Abra ambos buzones y confirme el enlace. Sin esto las solicitudes se guardan, pero no sale el correo.
Las cuentas nuevas de SES solo envían a correos verificados (para otros pida "production access").

### Paso 7. Desplegar el frontend
Repo `Portal-Ia-Front` → Actions → **Deploy frontend** → Run workflow. Después, abra la URL de CloudFront:
```
aws cloudformation describe-stacks --stack-name redeban-gobierno-ia --region us-east-1 --query "Stacks[0].Outputs[?OutputKey=='CloudFrontUrl'].OutputValue" --output text
```

### Paso 8. Primer ingreso
1. Abra la URL → "Acceso administradores".
2. Usuario: `ADMIN_USERNAME`. Contraseña: la clave temporal del correo.
3. El portal le pide definir su contraseña (12+ caracteres, mayúscula, minúscula, número y símbolo). Luego entra al panel.

### Paso 9. Crear más usuarios (ya desplegado)
Administración → **Usuarios** → Nuevo administrador → usuario y correo → **Crear e invitar**.
La persona recibe una clave temporal por correo y la cambia en su primer ingreso. Desde la misma pantalla puede:
reenviar la invitación (si aún no ha ingresado), deshabilitar, habilitar o eliminar. No puede actuar sobre su propio usuario y
siempre debe quedar al menos un administrador activo.

### Paso 10. Cargar el catálogo de agentes
Excel `.xlsx`, primera hoja, columnas `Nombre`, `Categoria`, `Descripcion`, `UsoPermitido`. Súbalo a CloudShell:
```
aws s3 cp agentes.xlsx s3://redeban-agents-catalog-<NUMERO_DE_CUENTA>/agentes.xlsx
```
La Lambda `processCatalog` publica `data/agents-catalog.json`. Hasta entonces la página Agentes muestra un error.

### Paso 11. Comprobar
| Prueba | Resultado |
|---|---|
| Abrir la URL sin sesión | Portal visible; FAQs y Agentes accesibles |
| Enviar un formulario | Registro en `redeban-form-submissions`, PDF en S3, correo al CoE |
| Panel → Noticias → Publicar | Aparece en Noticias y en la tabla `redeban-news` |
| Panel → Usuarios → Crear | Llega la invitación; la persona entra y cambia su clave |
| `curl <ApiBaseUrl>/admin/users` sin token | `401` |

Datos: consola → DynamoDB → Tables → *Explore table items*. Logs: CloudWatch → `/aws/lambda/redeban-...`.

## 5. Actualizar
Haga cambios, abra un pull request y haga merge a `main`. El workflow del repo correspondiente despliega solo.
Si cambia el contrato de la API, despliegue primero el backend y luego el frontend.
Para volver atrás: `git revert <commit>` y push a `main`.

## 6. Límites conocidos
- **El rol de despliegue del backend es `AdministratorAccess`.** SAM crea IAM, Lambda, API Gateway, DynamoDB, S3, Cognito y
  CloudFront. Solo lo puede asumir la rama `main` de ese repo, pero pida a seguridad una política más estricta
  (parámetro `BackendDeployPolicyArn`).
- **Contraseña olvidada:** no hay autoservicio. Un administrador elimina al usuario y lo vuelve a crear desde el panel, lo que envía
  una invitación nueva.
- **Deshabilitar** revoca las sesiones de refresco, pero un token ya emitido sigue siendo válido hasta 1 hora.
- **Correo de invitación:** Cognito lo envía desde su remitente por defecto (límite de 50 al día; puede caer en no deseado).
  Para un remitente propio, configure SES en el User Pool.
- **MFA** no está activado. Se puede agregar en Cognito si el área de seguridad lo exige.

## 7. Problemas frecuentes
| Síntoma | Solución |
|---|---|
| Falla `configure-aws-credentials` | `AWS_DEPLOY_ROLE_ARN` mal escrito, o repo/rama distintos a los del paso 3 |
| No llega la clave temporal | Revise no deseado. Panel → Usuarios → Reenviar invitación. Si es el primer administrador, vea el log del paso "Crear el primer administrador" |
| "El User Pool ya tiene usuarios" en el workflow | Es normal después del primer despliegue |
| El login dice "No se pudo iniciar sesión" | Falta el despliegue del frontend (`config.json`) o la clave es incorrecta |
| Error CORS | Abrir el portal por la URL de CloudFront |
| 403 en el panel | El usuario no está en el grupo `Admin` |
| No llega el correo de solicitudes | Falta el paso 6 |
| Agentes: "No se pudo cargar el catálogo" | Falta el paso 10 |
| Borrar el stack falla | Es intencional: el User Pool tiene protección contra borrado. Desactívela en Cognito si de verdad quiere borrarlo |

## Alternativa sin GitHub: CloudShell
`deploy-cloudshell.sh` (backend) y `publish-frontend.sh` (frontend) hacen el mismo despliegue desde CloudShell
subiendo los proyectos como `.zip`. Útil para una primera prueba o si GitHub no está disponible.
