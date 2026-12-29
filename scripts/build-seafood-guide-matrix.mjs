// Reproducible extractor for the committed FDA 2022 Seafood guide matrix-mark snapshot.
// Reads the local hash-verified archive (benchmark/m0/sources, gitignored PDF/index —
// PDF and full page index are NOT committed per benchmark/m0/sources/.gitignore) and
// writes only compact table-row hazard flags for tables 3-2, 3-3 and 3-4 into
// src/modules/screening/data/seafoodGuideMatrix.json.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(root, 'benchmark', 'm0', 'sources');

const EXPECT_PDF_SHA = '28d166877548f821004ef76cdc5dcd139402c4ced9f9f1bd4407ba3dc301765c';
const EXPECT_INDEX_SHA = '122e058dbfb94fa0a6c4f0205707260041fd8537bf612b0c6a4564509bb10932';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const pdfSha = sha(readFileSync(join(srcDir, 'guide-Seafood-202206.pdf')));
if (pdfSha !== EXPECT_PDF_SHA) throw new Error('PDF SHA-256 mismatch: ' + pdfSha);
const idxBytes = readFileSync(join(srcDir, 'extract-Seafood', 'index.json'));
const idxSha = sha(idxBytes);
if (idxSha !== EXPECT_INDEX_SHA) throw new Error('index.json SHA-256 mismatch: ' + idxSha);
const data = JSON.parse(idxBytes.toString('utf8'));
if (data.source !== pdfSha || data.pages.length !== 553) throw new Error('source/pages mismatch');

function cleanMarket(raw) {
  return raw.replace(/\.\s*\d[\d,\s]*/g, '').replace(/\s+/g, ' ').trim();
}
function cleanLatin(raw) {
  return raw.replace(/(\D)\d+(?:,\s*\d+)*$/, '$1').replace(/\s+/g, ' ').trim();
}
function fieldNotes(raw) {
  const m = /\.\s*(\d[\d,\s]*)$/.exec(raw.trim());
  if (!m) return [];
  return m[1].split(',').map((s) => s.trim()).filter(Boolean);
}

const rows = data.matrix
  .filter((r) => r.table === '3-2' || r.table === '3-3' || r.table === '3-4')
  .map((r) => ({
    id: r.id,
    table: r.table,
    pdf: r.pdf,
    market: cleanMarket(r.fields[0]),
    latin: cleanLatin(r.fields[1]),
    fieldNotes: fieldNotes(r.fields[0]),
    marks: r.marks.map((m) => ({
      chapter: m.chapter,
      token: m.token || null,
      notes: [...m.notes],
    })),
  }));

const payload = {
  version: '2026-12-29.1',
  sourceTitle: 'FDA Fish and Fishery Products Hazards and Controls Guidance, June 2022',
  originalPdfName: 'SeafoodHazardsGuide-CompleteDocument-June2022.pdf',
  sourcePdfSha256: EXPECT_PDF_SHA,
  sourceIndexSha256: EXPECT_INDEX_SHA,
  note: 'Table 3-2 / 3-3 / 3-4 row market names, Latin names and hazard marks (chapter, optional toxin code, footnote keys) extracted from SHA-256 verified index.json. Local-only PDF and full page index are not redistributed. Marks are non-binding reference hints, never blank-cell exclusions.',
  rowCount: rows.length,
  rows,
};

const outPath = join(root, 'src', 'modules', 'screening', 'data', 'seafoodGuideMatrix.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(payload), 'utf8');
console.log('wrote', outPath, 'rows=', rows.length, 'bytes=', Buffer.byteLength(JSON.stringify(payload)));
