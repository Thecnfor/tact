import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RPC_EVENT_NAMES, RPC_METHOD_NAMES, RPC_METHOD_SCHEMAS } from '../packages/contracts/dist/index.js';
import { z } from '../packages/contracts/node_modules/zod/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

// 1. Invoke surface parity: docs/worker-contract.md fenced block vs TS contract.
const workerContract = fs.readFileSync(path.join(ROOT, 'docs/worker-contract.md'), 'utf8');
const invokeBlock = workerContract.match(/## Invoke surface[\s\S]*?```\n([\s\S]*?)```/);
if (!invokeBlock) {
  errors.push('docs/worker-contract.md: invoke surface code block not found');
} else {
  const documented = invokeBlock[1]
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.match(/^([a-z][a-z0-9_]*)\(/)?.[1])
    .filter(Boolean)
    .sort();
  const tsMethods = [...RPC_METHOD_NAMES].sort();
  if (documented.length !== 31) {
    errors.push(`docs/worker-contract.md: expected 31 invoke methods, parsed ${documented.length}`);
  }
  if (JSON.stringify(documented) !== JSON.stringify(tsMethods)) {
    const missing = documented.filter((name) => !tsMethods.includes(name));
    const extra = tsMethods.filter((name) => !documented.includes(name));
    errors.push(`RPC method drift: missing in TS=[${missing.join(',')}] extra in TS=[${extra.join(',')}]`);
  }
}

// 2. Event surface parity.
const eventsBlock = workerContract.match(/^Events:([\s\S]*?)\n\n/m);
if (!eventsBlock) {
  errors.push('docs/worker-contract.md: Events line not found');
} else {
  const documentedEvents = [...eventsBlock[1].matchAll(/`([a-z]+:[a-z]+)`/g)].map((m) => m[1]).sort();
  const tsEvents = [...RPC_EVENT_NAMES].sort();
  if (JSON.stringify(documentedEvents) !== JSON.stringify(tsEvents)) {
    errors.push(`RPC event drift: docs=${documentedEvents.join(',')} vs TS=${tsEvents.join(',')}`);
  }
}

// 3. oRPC router keys must equal the contract method list exactly (no add/rename/remove).
const router = await import('../packages/core/dist/rpc/router.js');
const routerKeys = Object.keys(router.appRouter).sort();
const contractKeys = [...RPC_METHOD_NAMES].sort();
if (JSON.stringify(routerKeys) !== JSON.stringify(contractKeys)) {
  const missing = contractKeys.filter((name) => !routerKeys.includes(name));
  const extra = routerKeys.filter((name) => !contractKeys.includes(name));
  errors.push(`Router drift: missing=[${missing.join(',')}] extra=[${extra.join(',')}]`);
}
if (routerKeys.length !== 31) {
  errors.push(`Router must expose exactly 31 methods, found ${routerKeys.length}`);
}

// 4. Generated JSON Schema parity (Zod v4 z.toJSONSchema()).
const genDir = path.join(ROOT, 'packages/contracts/generated');
for (const [method, schema] of Object.entries(RPC_METHOD_SCHEMAS)) {
  const file = path.join(genDir, `${method}.params.schema.json`);
  if (!fs.existsSync(file)) {
    errors.push(`Missing generated schema: ${path.relative(ROOT, file)} (run pnpm contracts:sync)`);
    continue;
  }
  const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
  const fresh = z.toJSONSchema(schema);
  if (JSON.stringify(disk) !== JSON.stringify(fresh)) {
    errors.push(`Schema drift in ${path.relative(ROOT, file)} (run pnpm contracts:sync)`);
  }
}
const generatedCount = fs.existsSync(genDir)
  ? fs.readdirSync(genDir).filter((name) => name.endsWith('.params.schema.json')).length
  : 0;
if (generatedCount !== Object.keys(RPC_METHOD_SCHEMAS).length) {
  errors.push(
    `Generated schema count drift: ${generatedCount} files vs ${Object.keys(RPC_METHOD_SCHEMAS).length} methods`,
  );
}

// 5. SQLite DDL parity: embedded SCHEMA_SQL vs packages/core/schema.sql (comments/whitespace ignored).
const stripSql = (sql) => sql.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();
const dbSource = fs.readFileSync(path.join(ROOT, 'packages/core/src/db/index.ts'), 'utf8');
const embeddedSql = dbSource.match(/const SCHEMA_SQL = `\n([\s\S]*?)\n`;/)?.[1];
if (!embeddedSql) {
  errors.push('packages/core/src/db/index.ts: SCHEMA_SQL block not found');
} else {
  const schemaFile = fs.readFileSync(path.join(ROOT, 'packages/core/schema.sql'), 'utf8');
  if (stripSql(embeddedSql) !== stripSql(schemaFile)) {
    errors.push('SQLite schema drift: SCHEMA_SQL in db/index.ts differs from packages/core/schema.sql');
  }
}

// 6. Frozen sidecar protocol parity: constants in sidecar/src/index.ts vs @tact/contracts.
const sidecarIndex = fs.readFileSync(path.join(ROOT, 'sidecar/src/index.ts'), 'utf8');
const sidecarWorkflow = fs.readFileSync(path.join(ROOT, 'sidecar/src/workflow.ts'), 'utf8');
const contractProtocol = fs.readFileSync(path.join(ROOT, 'packages/contracts/src/protocol.ts'), 'utf8');
for (const constName of [
  'METHOD_HELLO',
  'METHOD_BROWSER_LAUNCH',
  'METHOD_BROWSER_CLOSE',
  'METHOD_STORAGE_STATE',
  'METHOD_SESSION_RESTORE',
  'METHOD_WAIT_FOR_LOGIN',
  'METHOD_CAPTURE_LOGIN',
  'METHOD_WORKFLOW_RUN',
  'METHOD_WORKFLOW_CANCEL',
  'METHOD_SCREENSHOT',
]) {
  const pattern = new RegExp(`export const ${constName}\\s*=\\s*([^;\\n]+)`);
  const sidecarValue = sidecarIndex.match(new RegExp(`const ${constName}\\s*=\\s*([^;\\n]+)`))?.[1]?.trim();
  const contractValue = contractProtocol.match(pattern)?.[1]?.trim();
  if (!sidecarValue || !contractValue) {
    errors.push(`Sidecar protocol constant missing: ${constName}`);
  } else if (sidecarValue.replace(/["']/g, '') !== contractValue.replace(/["']/g, '')) {
    errors.push(`Sidecar protocol drift: ${constName} sidecar=${sidecarValue} contracts=${contractValue}`);
  }
}
for (const constName of ['HOST_CLASSIFY', 'HOST_ACTIVITY', 'HOST_RECORD', 'HOST_SHOULD_CONTINUE']) {
  const contractValue = contractProtocol
    .match(new RegExp(`export const ${constName}\\s*=\\s*([^;\\n]+)`))?.[1]
    ?.trim();
  if (!contractValue) {
    errors.push(`Sidecar protocol constant missing: ${constName}`);
    continue;
  }
  const literal = contractValue.replace(/["']/g, '');
  if (!sidecarWorkflow.includes(`"${literal}"`) && !sidecarWorkflow.includes(`'${literal}'`)) {
    errors.push(`Sidecar workflow does not call host method ${literal} (${constName})`);
  }
}

// 7. Ten frozen industry templates.
const templateDir = path.join(ROOT, 'packages/core/templates');
const templates = fs
  .readdirSync(templateDir)
  .filter((name) => name.endsWith('.json'))
  .sort();
if (templates.length !== 10) {
  errors.push(`Expected 10 frozen templates in packages/core/templates, found ${templates.length}`);
}
const templatesData = fs.readFileSync(path.join(ROOT, 'packages/core/src/engine/templates-data.ts'), 'utf8');
for (const file of templates) {
  const id = file.replace(/\.json$/, '');
  const generated = path.join(ROOT, 'packages/core/src/engine/templates', `${id}.ts`);
  if (!fs.existsSync(generated)) {
    errors.push(`missing generated template module ${id} (run pnpm templates:sync)`);
    continue;
  }
  if (!templatesData.includes(`'${id}'`) && !templatesData.includes(`"${id}"`)) {
    errors.push(`templates-data.ts missing template ${id} (run pnpm templates:sync)`);
  }
}

if (errors.length > 0) {
  console.error('Contract verification failed:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `Contract parity verified: ${contractKeys.length} invoke methods, ${RPC_EVENT_NAMES.length} events, ` +
    `${Object.keys(RPC_METHOD_SCHEMAS).length} Zod JSON Schemas, ${templates.length} templates.`,
);
