// Download local sentence-embedding model weights into models/semantic (gitignored).
// Runtime inference never accesses the network (allowRemoteModels=false).
import fs from 'node:fs';
import path from 'node:path';

const MODEL_ID = 'Xenova/bge-base-zh-v1.5';
const FILES = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/model_quantized.onnx',
];
const root = path.resolve(process.cwd(), process.env.SEMANTIC_MODEL_DIR || 'models/semantic');
const dir = path.join(root, MODEL_ID);
const endpoint = (process.env.HF_ENDPOINT || 'https://hf-mirror.com').replace(/\/+$/, '');

fs.mkdirSync(path.join(dir, 'onnx'), { recursive: true });

for (const rel of FILES) {
  const dest = path.join(dir, rel);
  if (fs.existsSync(dest) && fs.statSync(dest).size > 100) {
    console.log(`[skip] ${rel} already present (${fs.statSync(dest).size} bytes)`);
    continue;
  }
  const url = `${endpoint}/${MODEL_ID}/resolve/main/${rel}`;
  console.log(`[get ] ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error(`Unexpectedly small file from ${url}: ${buf.length} bytes`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  console.log(`[save] ${rel} -> ${buf.length} bytes`);
}
console.log('Semantic model ready at', dir);
