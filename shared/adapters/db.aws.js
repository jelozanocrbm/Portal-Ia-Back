// Persistencia en DynamoDB. Las credenciales las aporta el rol IAM de la Lambda (sin claves).
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const {
  DynamoDBDocumentClient,
  ScanCommand,
  PutCommand,
  DeleteCommand,
  GetCommand,
  QueryCommand
} = require("@aws-sdk/lib-dynamodb");
const { ENTITIES } = require("../entities");

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const tableOf = (entity) => process.env[ENTITIES[entity].envTable];
const keyOf = (entity, id) => ({ [ENTITIES[entity].key]: id });

async function get(entity, id) {
  const res = await ddb.send(new GetCommand({ TableName: tableOf(entity), Key: keyOf(entity, id) }));
  return res.Item || null;
}

async function put(entity, item) {
  await ddb.send(new PutCommand({ TableName: tableOf(entity), Item: item }));
  return item;
}

async function remove(entity, id) {
  await ddb.send(new DeleteCommand({ TableName: tableOf(entity), Key: keyOf(entity, id) }));
}

/** Lee toda la tabla, siguiendo la paginacion de 1 MB de DynamoDB. */
async function scanAll(entity) {
  const items = [];
  let startKey;
  do {
    const res = await ddb.send(new ScanCommand({ TableName: tableOf(entity), ExclusiveStartKey: startKey }));
    items.push(...(res.Items || []));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}

/** Una pagina de resultados; con `type` consulta el indice type-createdAt (mas recientes primero). */
async function page(entity, { limit = 20, startKey, type } = {}) {
  const cmd = type
    ? new QueryCommand({
        TableName: tableOf(entity),
        IndexName: ENTITIES[entity].typeIndex,
        KeyConditionExpression: "#t = :t",
        ExpressionAttributeNames: { "#t": "type" },
        ExpressionAttributeValues: { ":t": type },
        ScanIndexForward: false,
        Limit: limit,
        ExclusiveStartKey: startKey
      })
    : new ScanCommand({ TableName: tableOf(entity), Limit: limit, ExclusiveStartKey: startKey });
  const res = await ddb.send(cmd);
  return { items: res.Items || [], lastKey: res.LastEvaluatedKey || null };
}

module.exports = { get, put, remove, scanAll, page };
