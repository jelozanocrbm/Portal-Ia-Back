#!/usr/bin/env bash
# Crea un administrador en Cognito (el User Pool es solo para administradores: grupo Admin). Ejecutar en CloudShell o con AWS CLI.
#   bash scripts/create-user.sh <usuario> <correo> <Admin> '<Clave12+!>'
# La clave queda como permanente (el usuario puede ingresar de inmediato). Entreguela por un canal seguro.
set -euo pipefail
USERNAME="${1:?usuario}"; EMAIL="${2:?correo}"; GROUP="${3:?grupo}"; PASS="${4:?clave}"
STACK="${STACK:-redeban-gobierno-ia}"
REGION="${REGION:-us-east-1}"
POOL_ID=$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)

aws cognito-idp admin-create-user --user-pool-id "$POOL_ID" --username "$USERNAME" --region "$REGION" \
  --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true \
  --message-action SUPPRESS >/dev/null
# --permanent deja la clave lista para usar (sin pantalla de cambio obligatorio).
aws cognito-idp admin-set-user-password --user-pool-id "$POOL_ID" --username "$USERNAME" \
  --password "$PASS" --permanent --region "$REGION"
aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL_ID" --username "$USERNAME" \
  --group-name "$GROUP" --region "$REGION"
echo "Usuario '$USERNAME' creado en el grupo '$GROUP'."
