// Offline precomputation of archetype prototype embeddings (CLS pooling, L2-normalized).
// Stored as base64-encoded Int16Array quantized by 10000 to keep repo JSON compact.
// Run after changing src/domain/hazard/semanticArchetypes.ts: npm run model:archetypes
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('tsx/cjs');
const { ARCHETYPES, ARCHETYPE_MODEL, ARCHETYPE_POOLING, ARCHETYPE_DIM } = require('../src/domain/hazard/semanticArchetypes.ts');
const transformers = await import('@huggingface/transformers');

transformers.env.allowLocalModels = true;
transformers.env.allowRemoteModels = false;
transformers.env.localModelPath = path.resolve(process.cwd(), 'models/semantic');

const allPrototypes = ARCHETYPES.flatMap((a) => a.prototypes);
const output = await transformers.pipeline('feature-extraction', ARCHETYPE_MODEL, { dtype: 'q8' }).then((p) => p(allPrototypes, { pooling: ARCHETYPE_POOLING, normalize: true }));

const dim = output.dims[output.dims.length - 1];
if (dim !== ARCHETYPE_DIM) throw new Error(`Expected dim ${ARCHETYPE_DIM}, got ${dim}`);

const archVectors = {};
let offset = 0;
for (const a of ARCHETYPES) {
  const list = [];
  for (let i = 0; i < a.prototypes.length; i++) {
    const slice = output.data.subarray(offset * dim, (offset + 1) * dim);
    const q = new Int16Array(dim);
    for (let d = 0; d < dim; d++) q[d] = Math.round(slice[d] * 10000);
    list.push(Buffer.from(q.buffer, q.byteOffset, q.byteLength).toString('base64'));
    offset++;
  }
  archVectors[a.id] = list;
}
if (offset !== allPrototypes.length) throw new Error('Offset mismatch');

const outPath = path.resolve('src/modules/embedding/data/stepArchetypeEmbeddings.json');
const payload = {
  model: ARCHETYPE_MODEL,
  pooling: ARCHETYPE_POOLING,
  dim,
  scale: 10000,
  quantization: 'int16-base64',
  archetypes: archVectors,
};
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload));
console.log(`Wrote ${outPath} (${fs.statSync(outPath).size} bytes, ${ARCHETYPES.length} archetypes, ${offset} prototype vectors)`);
