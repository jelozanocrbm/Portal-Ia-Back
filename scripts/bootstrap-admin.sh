#!/usr/bin/env bash
# Crea el PRIMER administrador, solo si el User Pool esta vacio. Es idempotente: en despliegues
# posteriores no hace nada. No usa ni guarda contrasenas: Cognito envia una clave temporal al correo
# y la persona la cambia en su primer ingreso. Los demas usuarios se crean desde el panel (Administracion > Usuarios).
#   ADMIN_USERNAME=admin.coe ADMIN_EMAIL=persona@redeban.com bash scripts/bootstrap-admin.sh
set -euo pipefail
: "${ADMIN_USERNAME:?Define ADMIN_USERNAME}"
: "${ADMIN_EMAIL:?Define ADMIN_EMAIL}"
STACK="${STACK_NAME:-${STACK:-redeban-gobierno-ia}}"
REGION="${AWS_REGION:-${REGION:-us-east-1}}"

POOL_ID=$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)

EXISTING=$(aws cognito-idp list-users --user-pool-id "$POOL_ID" --region "$REGION" --limit 1 \
  --query 'length(Users)' --output text)
if [ "$EXISTING" != "0" ]; then
  echo "El User Pool ya tiene usuarios: no se crea el administrador inicial."
  exit 0
fi

aws cognito-idp admin-create-user --user-pool-id "$POOL_ID" --region "$REGION" \
  --username "$ADMIN_USERNAME" \
  --user-attributes Name=email,Value="$ADMIN_EMAIL" Name=email_verified,Value=true \
  --desired-delivery-mediums EMAIL >/dev/null
aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL_ID" --region "$REGION" \
  --username "$ADMIN_USERNAME" --group-name Admin
echo "Administrador inicial '$ADMIN_USERNAME' creado. La clave temporal se envio a $ADMIN_EMAIL."
