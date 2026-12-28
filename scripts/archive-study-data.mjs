#!/usr/bin/env node
// Phase 2B (B0) pre-destruction read-only archive of Study-side tables and SemanticEvent.
// - Enforces a real Postgres READ ONLY transaction (verified via SHOW transaction_read_only).
// - Writes one JSONL file per table to --out-dir (must be OUTSIDE the repository root).
// - Re-reads each written file from disk, verifies row count and SHA-256, and emits a manifest.
// - Performs ZERO writes/deletes on the database. Safe to run in Render Shell or locally.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const cwdRequire = createRequire(path.join(process.cwd(), 'package.json'));
const repoRequire = createRequire(path.join(repoRoot, 'package.json'));

let PrismaClient;
try {
  ({ PrismaClient } = cwdRequire('@prisma/client'));
} catch {
  ({ PrismaClient } = repoRequire('@prisma/client'));
}

const TABLES = [
  'HaccpStudy',
  'StudyRevision',
  'StudyScope',
  'StudyFile',
  'StudyFact',
  'StudyFactReview',
  'StudyFactSource',
  'ReviewSnapshot',
  'SemanticEvent',
];

function parseArgs(argv) {
  const out = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const [k, ...rest] = arg.slice(2).split('=');
    out[k] = rest.length ? rest.join('=') : 'true';
  }
  return out;
}

function serializeRow(row) {
  return JSON.stringify(row, (_k, v) => {
    if (typeof v === 'bigint') return v.toString();
    if (typeof v === 'object' && v !== null && typeof v.toFixed === 'function' && v.constructor?.name === 'Decimal') {
      return v.toString();
    }
    return v;
  });
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function redactUrl(raw) {
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.hostname}:${u.port || '5432'}${u.pathname}`;
  } catch {
    return 'redacted';
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(args['out-dir'] || '');
  if (!args['out-dir']) {
    console.error('缺少必需参数 --out-dir=<仓库外目录>');
    process.exit(2);
  }
  const rel = path.relative(repoRoot, outDir);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    console.error(`--out-dir 必须位于仓库目录之外: ${outDir}`);
    process.exit(2);
  }
  const url = args.url || process.env.DATABASE_URL;
  if (!url) {
    console.error('缺少 DATABASE_URL 或 --url=<postgres url>');
    process.exit(2);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const label = args.label || 'study-archive';
  const prisma = new PrismaClient({ datasources: { db: { url } } });

  let tableLines;
  let readOnlyVerified = false;
  try {
    tableLines = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        await tx.$executeRawUnsafe('SET LOCAL statement_timeout = 60000');
        const ro = await tx.$queryRawUnsafe('SHOW transaction_read_only');
        if (ro[0]?.transaction_read_only !== 'on') {
          throw new Error(`只读事务校验失败: ${JSON.stringify(ro)}`);
        }
        readOnlyVerified = true;
        const result = {};
        for (const t of TABLES) {
          const rows = await tx.$queryRawUnsafe(`SELECT * FROM "${t}"`);
          result[t] = rows.map(serializeRow);
        }
        return result;
      },
      { maxWait: 10000, timeout: 90000 },
    );
  } finally {
    await prisma.$disconnect();
  }

  const items = {};
  for (const t of TABLES) {
    const body = tableLines[t].length ? `${tableLines[t].join('\n')}\n` : '';
    const finalPath = path.join(outDir, `${label}-${t}-${stamp}.jsonl`);
    const tmpPath = `${finalPath}.tmp`;
    fs.writeFileSync(tmpPath, body, { encoding: 'utf8' });
    fs.renameSync(tmpPath, finalPath);
    const onDisk = fs.readFileSync(finalPath);
    const lines = onDisk.length ? onDisk.toString('utf8').trimEnd().split('\n') : [];
    if (lines.length !== tableLines[t].length) {
      throw new Error(`${t} 落盘行数不符: ${lines.length} != ${tableLines[t].length}`);
    }
    items[t] = { count: tableLines[t].length, file: finalPath, sha256: sha256Hex(onDisk) };
  }

  const manifest = {
    label,
    createdAt: new Date().toISOString(),
    source: redactUrl(url),
    readOnlyTransactionVerified: readOnlyVerified,
    totalRows: Object.values(items).reduce((s, x) => s + x.count, 0),
    items,
  };
  const manifestJson = JSON.stringify(manifest, null, 2);
  const manifestPath = path.join(outDir, `${label}-manifest-${stamp}.json`);
  fs.writeFileSync(manifestPath, manifestJson, 'utf8');
  const manifestSha = sha256Hex(Buffer.from(manifestJson, 'utf8'));
  fs.writeFileSync(`${manifestPath}.sha256`, `${manifestSha}  ${path.basename(manifestPath)}\n`, 'utf8');

  console.log(JSON.stringify({ ok: true, manifestPath, manifestSha256: manifestSha, totalRows: manifest.totalRows, items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.count])) }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
