// Build pinned official-snapshot full-text JSON for FDA PCHF draft guidance chapters.
// Sources: official chapter PDFs downloaded from fda.gov (URLs in scripts/pchf-source-manifest.mjs).
// Per FDA Website Policies (https://www.fda.gov/about-fda/about-website/website-policies), FDA website
// contents are generally in the public domain; copy date and source URLs are recorded as FDA recommends.
// Usage: node scripts/build-pchf-guide-knowledge.mjs [--download]
// Re-running against unmodified PDF snapshots must produce byte-identical output.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getDocument } from '../node_modules/pdfjs-dist/legacy/build/pdf.mjs';
import {
  PCHF_SOURCES,
  PCHF_COMING_SOON,
  PCHF_SOURCE_DIR,
  PCHF_SNAPSHOT_DATE,
  PCHF_LANDING_URL,
  PCHF_DOCKET_NUMBER,
} from './pchf-source-manifest.mjs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'src/modules/knowledge/data/fdaPchfGuideKnowledge.json');
const DOWNLOAD = process.argv.includes('--download');
const stdFonts = path.resolve(ROOT, 'node_modules/pdfjs-dist/standard_fonts') + path.sep;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function cleanLines(lines) {
  return lines.filter(
    (l) =>
      !/^Contains Non-?binding Recommendations$/i.test(l) &&
      !/^Draft\s*[-–]\s*Not for Implementation$/i.test(l) &&
      !/ - Page \d+$/.test(l),
  );
}

async function extractPageLines(doc) {
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (typeof it.str !== 'string' || !it.str.trim()) continue;
      const y = Math.round(it.transform[5] * 2) / 2;
      const x = it.transform[4];
      let row = rows.find((r) => Math.abs(r.y - y) <= 1.5);
      if (!row) {
        row = { y, cells: [] };
        rows.push(row);
      }
      row.cells.push({ x, str: it.str, w: it.width || 0 });
    }
    rows.sort((a, b) => b.y - a.y);
    const lines = [];
    for (const r of rows) {
      r.cells.sort((a, b) => a.x - b.x);
      let s = '';
      let lastEnd = null;
      for (const c of r.cells) {
        if (lastEnd !== null && c.x - lastEnd > 2.2 && !s.endsWith(' ')) s += ' ';
        s += c.str;
        lastEnd = c.x + c.w;
      }
      const norm = s
        .trim()
        .replace(/\s+/g, ' ')
        // re-separate section number glued to capitalized heading word (overlapping PDF span widths)
        .replace(/^(\d+\.\d+(?:\.\d+)*\.?)([A-Z][a-z])/, '$1 $2')
        .replace(/^A1\.(\d+(?:\.\d+)*)([A-Z][a-z])/, 'A1.$1 $2');
      if (norm) lines.push(norm);
    }
    pages.push(cleanLines(lines));
  }
  return pages;
}

function findStarts(s, flat) {
  const starts = [];
  if (s.key === 'intro') {
    const isH = (l) => /^(?:I|II|III|IV|V|VI|VII)\.\s+[A-Z]/.test(l) && l.length < 120;
    flat.forEach((o, i) => {
      if (o.pdfPage >= 2 && isH(o.text)) starts.push({ ...o, idx: i });
    });
    return starts;
  }
  if (s.key === 'app2') {
    const isH = (l) => (/^Form\s+\d+-\w+\s*:\s*\S/.test(l) && l.length < 180) || l === 'Introduction';
    flat.forEach((o, i) => {
      if (o.pdfPage >= 2 && isH(o.text)) starts.push({ ...o, idx: i });
    });
    return starts;
  }
  if (s.key === 'app3') {
    const isH = (l) =>
      /^Table\s+3-[A-Z]\.?\s+[A-Z]/.test(l) &&
      !/^Table\s+3-[A-Z]\.?\s+(?:contains|is|provides|lists|presents|shows)/.test(l) &&
      l.length < 180;
    flat.forEach((o, i) => {
      if (isH(o.text)) starts.push({ ...o, idx: i });
    });
    starts.unshift({ idx: 0, text: 'Introduction: D-value, z-value and use of tables', pdfPage: 1 });
    return starts;
  }
  const pfx = s.key === 'app1' ? 'A1.1' : `${s.num}.1`;
  const firstRe = new RegExp('^' + pfx.replace('.', '\\.') + '\\.?\\s+[A-Z]');
  const matches = flat.map((o, i) => (firstRe.test(o.text) ? i : -1)).filter((i) => i >= 0);
  if (!matches.length) throw new Error(`${s.code}: body start heading ${pfx} not found`);
  const bodyStart = matches[matches.length - 1];
  const hRe =
    s.key === 'app1'
      ? /^A1\.\d+(?:\.\d+){0,3}\.?\s+[A-Z“(]/
      : new RegExp('^' + s.num + '\\.\\d+(?:\\.\\d+){0,3}\\.?\\s+[A-Z0-9“(]');
  flat.forEach((o, i) => {
    if (i >= bodyStart && o.text.length < 190 && hRe.test(o.text)) starts.push({ ...o, idx: i });
  });
  return starts;
}

function secNumOf(title, fallback) {
  const m =
    title.match(/^(A1\.\d+(?:\.\d+){0,3}|\d+\.\d+(?:\.\d+){0,3}|[IVX]+)\.?(?=\s)/) ||
    title.match(/^(Form\s+\d+-\w+|Table\s+3-[A-Z])(?=\s|:|\.)/);
  return m ? m[1] : fallback;
}

function slugSec(num, order) {
  const clean = num
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9.-]/g, '')
    .toLowerCase();
  return `${order}-${clean || 'sec'}`;
}

function pageBodyText(lines) {
  const out = [];
  for (const l of lines) {
    if (l.startsWith('• ') || l.startsWith('•\t')) out.push('\n' + l);
    else out.push(l);
  }
  return out
    .join(' ')
    .replace(/\s+\n/g, '\n')
    .replace(/\n\s+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const units = [];
const sections = [];

for (const s of PCHF_SOURCES) {
  const pdfPath = path.join(ROOT, PCHF_SOURCE_DIR, s.file);
  if (DOWNLOAD || !fs.existsSync(pdfPath)) {
    fs.mkdirSync(path.dirname(pdfPath), { recursive: true });
    const res = await fetch(s.url, { headers: { 'user-agent': 'Mozilla/5.0' } });
    if (!res.ok) throw new Error(`Download failed ${res.status}: ${s.url}`);
    fs.writeFileSync(pdfPath, Buffer.from(await res.arrayBuffer()));
  }
  const buf = fs.readFileSync(pdfPath);
  const digest = sha256(buf);
  if (digest !== s.expectedSha256) {
    throw new Error(`${s.code} SHA-256 mismatch! expected ${s.expectedSha256} got ${digest}. Refusing to build from unpinned bytes.`);
  }
  const doc = await getDocument({ data: new Uint8Array(buf), standardFontDataUrl: stdFonts, verbosity: 0 }).promise;
  const pages = await extractPageLines(doc);
  const flat = [];
  pages.forEach((lines, pi) => lines.forEach((text) => flat.push({ text, pdfPage: pi + 1 })));
  const starts = findStarts(s, flat);

  // Header/draft status check: every unit must carry draft wording on its pages or cover
  const headSample = flat.slice(0, 60).map((o) => o.text).join(' ');
  const isDraft = /draft\s*[-–]\s*not for implementation|draft guidance for industry|draft guidance/i.test(headSample);
  if (!isDraft) throw new Error(`${s.code}: draft status marker not detected — manual review required`);

  const rawSlices = [];
  for (let n = 0; n < starts.length; n++) {
    const a = starts[n].idx;
    const b = n + 1 < starts.length ? starts[n + 1].idx : flat.length;
    let title = starts[n].text;
    let bodyStartIdx = a + 1;
    // Join a single wrapped title continuation line starting with lowercase
    const next = flat[bodyStartIdx];
    if (next && next.pdfPage <= starts[n].pdfPage + 1) {
      const nt = next.text;
      if (/^[a-z]/.test(nt) && title.length >= 38 && !/[.::?]$/.test(title) && nt.length < 90 && !/^\d/.test(nt)) {
        title = title + ' ' + nt;
        bodyStartIdx += 1;
      }
    }
    const sliceItems = flat.slice(bodyStartIdx, b);
    const byPage = new Map();
    for (const it of sliceItems) {
      const arr = byPage.get(it.pdfPage) || [];
      arr.push(it.text);
      byPage.set(it.pdfPage, arr);
    }
    const paragraphs = [...byPage.entries()]
      .map(([pg, ls]) => {
        const txt = pageBodyText(ls);
        return txt ? `[PDF p.${pg}] ${txt}` : null;
      })
      .filter(Boolean);
    rawSlices.push({ headingEn: title, startPdfPage: starts[n].pdfPage, paragraphs });
  }

  // Fold pure parent headings (zero body lines before next subheading) forward as context into the next slice.
  const nonEmpty = [];
  let pendingParents = [];
  for (const cur of rawSlices) {
    if (cur.paragraphs.length === 0) {
      pendingParents.push({ headingEn: cur.headingEn, pdfPage: cur.startPdfPage });
      continue;
    }
    if (pendingParents.length) {
      const ctxParas = pendingParents.map((p) => `[PDF p.${p.pdfPage}] [Parent section heading] ${p.headingEn}`);
      nonEmpty.push({ ...cur, headingEn: cur.headingEn, paragraphs: [...ctxParas, ...cur.paragraphs] });
      pendingParents = [];
    } else {
      nonEmpty.push(cur);
    }
  }
  if (!nonEmpty.length) throw new Error(`${s.code}: zero extracted sections`);

  nonEmpty.forEach((x, idx) => {
    const secNum = secNumOf(x.headingEn, s.key === 'intro' && idx === 0 ? 'I' : `SEC-${idx + 1}`);
    const pStart = Number(x.paragraphs[0].match(/^\[PDF p\.(\d+)\]/)?.[1] || x.startPdfPage);
    const pEnd = Number(x.paragraphs[x.paragraphs.length - 1].match(/^\[PDF p\.(\d+)\]/)?.[1] || pStart);
    const id = `pchf-${s.key}-${slugSec(secNum, idx + 1)}`;
    const plainFirst = x.paragraphs.join(' ').replace(/\[PDF p\.\d+\]\s*/g, '').slice(0, 200).trim();
    sections.push({
      id,
      unitCode: s.code,
      unitKey: s.key,
      unitOrder: s.order,
      sectionOrder: idx + 1,
      secNum,
      citation: `${s.num ? `PCHF 第${s.num}章` : s.code === 'INTRO' ? 'PCHF 导言' : s.code === 'APP1' ? 'PCHF 附录1' : s.code === 'APP2' ? 'PCHF 附录2' : 'PCHF 附录3'} · ${secNum}`,
      headingEn: x.headingEn,
      pdfPageStart: pStart,
      pdfPageEnd: pEnd,
      summaryExcerpt: plainFirst,
      paragraphs: x.paragraphs,
    });
  });

  units.push({
    code: s.code,
    key: s.key,
    order: s.order,
    num: s.num ?? null,
    titleEn: s.titleEn,
    titleZh: s.titleZh,
    url: s.url,
    frNoticeUrl: s.frNoticeUrl || null,
    sha256: digest,
    bytes: buf.length,
    pageCount: doc.numPages,
    isDraft,
    statusLabel: 'FDA 草案指南（Draft – 非约束性建议，Not for Implementation）',
    methodNoteZh: s.methodNoteZh,
    keywordsZh: s.keywordsZh,
    cfrAnchors: s.cfrAnchors,
    sectionCount: nonEmpty.length,
  });
}

const payload = {
  version: '2026-12-30.1',
  snapshotDate: PCHF_SNAPSHOT_DATE,
  docketNumber: PCHF_DOCKET_NUMBER,
  landingUrl: PCHF_LANDING_URL,
  copyrightPolicy:
    'FDA Website Policies state that contents of www.fda.gov are generally not copyrighted / in the public domain unless otherwise noted. Copy date (2026-12-30) and official source URLs are recorded per FDA recommendation to help users detect updates.',
  overallDraftNotice:
    '本模块全部 15 个已发布单元当前在 FDA 官网均为草案指南（Draft Not for implementation · Contains non-binding recommendations），含 2026-10-22 宣布发布的第 12 章；另有 6 章（第 7、8、9、10、13、17 章）官网仍标注 Coming Soon 尚无官方 PDF。指南不代表强制法规义务，不预填 S/L、不自动判 CCP/OPRP，正式合规判断以 21 CFR Part 117 eCFR 现行正文为准。',
  units,
  comingSoon: PCHF_COMING_SOON,
  sections,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const json = JSON.stringify(payload, null, 2) + '\n';
fs.writeFileSync(OUT, json, 'utf8');
const outSha = sha256(Buffer.from(json, 'utf8'));
console.log(`Built ${OUT}`);
console.log(`Units: ${units.length}, sections: ${sections.length}, pages (sum of unit PDF pages): ${units.reduce((a, u) => a + u.pageCount, 0)}, size: ${Buffer.byteLength(json)} bytes, sha256: ${outSha}`);
for (const u of units) console.log(`  ${u.code.padEnd(5)} pages=${String(u.pageCount).padStart(3)} sections=${String(u.sectionCount).padStart(3)} draft=${u.isDraft}`);
