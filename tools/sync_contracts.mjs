import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RPC_METHOD_SCHEMAS } from '../packages/contracts/dist/index.js';
import { z } from '../packages/contracts/node_modules/zod/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'packages', 'contracts', 'generated');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Remove schemas for methods that no longer exist so the directory mirrors the contract.
const expected = new Set(Object.keys(RPC_METHOD_SCHEMAS).map((method) => `${method}.params.schema.json`));
for (const entry of fs.readdirSync(OUT_DIR)) {
  if (!expected.has(entry)) fs.rmSync(path.join(OUT_DIR, entry), { force: true });
}

let count = 0;
for (const [method, schema] of Object.entries(RPC_METHOD_SCHEMAS)) {
  const safeName = `${method}.params.schema.json`;
  const jsonSchema = z.toJSONSchema(schema);
  fs.writeFileSync(path.join(OUT_DIR, safeName), `${JSON.stringify(jsonSchema, null, 2)}\n`, 'utf8');
  count += 1;
}

console.log(`Synced ${count} JSON Schemas from Zod v4 to packages/contracts/generated/`);
