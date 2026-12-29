import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  cfrPartMetas,
  cfrSections,
  cfrHaccpRules,
  evaluateCfrRule,
  verifyCfrSnapshotHash,
  buildCfrProfileSummaries,
  searchCfrHaccpSections,
  type CfrRuleContext,
  type CfrProfileId,
  type CfrEvidence,
} from '../src/modules/screening/cfrHaccpRules';
import { scopeSchema, scopeOptions, scopeOptionLabel, scopeHints } from '../src/domain/screening/screenContext';

// Independent XML parser (test oracle) — must agree character-for-character with pinned JSON.
function decodeXml(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&sect;/g, '§')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function parseSections(xml: string, partNumber: string) {
  return [...xml.matchAll(/<DIV8[^>]*\bN="([^"]+)"[^>]*>([\s\S]*?)<\/DIV8>/g)].map((m) => {
    const before = xml.slice(0, m.index);
    const subs = [...before.matchAll(/<DIV6[^>]*\bN="([^"]+)"[^>]*>[\s\S]*?<HEAD>([\s\S]*?)<\/HEAD>/g)];
    const subpart = subs.length ? subs[subs.length - 1][1] : '';
    const headingEn = decodeXml(m[2].match(/<HEAD>([\s\S]*?)<\/HEAD>/)?.[1] ?? '').replace(
      new RegExp(`^${m[1].replace('.', '\\.')}\\s*`), '',
    ).trim();
    const paragraphs = [...m[2].matchAll(/<P>([\s\S]*?)<\/P>/g)].map((p) => decodeXml(p[1]));
    return { num: m[1], subpart, headingEn, paragraphs };
  });
}

const ev = (value: boolean, anchor = 'A#1'): CfrEvidence => ({ value, anchor, verified: true });

test('官方 XML 快照字节哈希锁定且两个时点内容一致', () => {
  assert.equal(cfrPartMetas.length, 3);
  for (const m of cfrPartMetas) {
    assert.deepEqual(m.snapshotDates, ['2026-09-02', '2026-12-16']);
    for (const d of m.snapshotDates) {
      const file = path.join(process.cwd(), 'benchmark/m0/sources', `${m.part}-${d}.xml`);
      const bytes = fs.readFileSync(file);
      const hash = crypto.createHash('sha256').update(bytes).digest('hex');
      assert.equal(hash, m.sha256, `${m.part}-${d}.xml`);
      assert.equal(verifyCfrSnapshotHash(m.part, d), true);
    }
  }
  assert.equal(verifyCfrSnapshotHash('123', '2026-01-01'), false);
});

test('知识库 36 个条款的英文标题与逐段正文与官方 XML 原文完全一致', () => {
  assert.equal(cfrSections.length, 36);
  assert.equal(cfrSections.filter((s) => s.part === '123').length, 13);
  assert.equal(cfrSections.filter((s) => s.part === '120').length, 15);
  assert.equal(cfrSections.filter((s) => s.part === '417').length, 8);

  for (const m of cfrPartMetas) {
    const xml = fs.readFileSync(path.join(process.cwd(), `benchmark/m0/sources/${m.part}-2026-12-16.xml`), 'utf8');
    const expected = parseSections(xml, m.part);
    const actual = cfrSections.filter((s) => s.part === m.part);
    assert.equal(actual.length, expected.length);
    for (let i = 0; i < expected.length; i++) {
      assert.equal(actual[i].num, expected[i].num);
      assert.equal(actual[i].citation, `§${expected[i].num}`);
      assert.equal(actual[i].subpart, expected[i].subpart);
      assert.equal(actual[i].headingEn, expected[i].headingEn, `heading §${expected[i].num}`);
      assert.deepEqual(actual[i].paragraphs, expected[i].paragraphs, `paragraphs §${expected[i].num}`);
      assert.ok(actual[i].headingZh.trim() && actual[i].summaryZh.trim(), `缺少中文说明 §${expected[i].num}`);
    }
  }
});

test('核查规则编号唯一，条款引用均存在于对应 Part 的收录章节且规则数量充足', () => {
  const ids = new Set(cfrHaccpRules.map((r) => r.id));
  assert.equal(ids.size, cfrHaccpRules.length);
  for (const r of cfrHaccpRules) {
    const meta = cfrPartMetas.find((m) => m.key === r.profile)!;
    const ok = cfrSections.some((s) => s.part === meta.part && (s.num === r.section || s.num.startsWith(r.section + '.')));
    assert.ok(ok, `规则 ${r.id} 引用未知章节 ${r.clause}（解析为 ${r.section}）`);
    assert.ok(r.clause.includes(r.section), `条款文本与 section 不一致：${r.clause} vs ${r.section}`);
    assert.ok(r.need.length >= 1 && r.exception.length > 0 && r.hit.length > 0);
  }
  assert.ok(cfrHaccpRules.filter((r) => r.profile === 'FDA_123').length >= 14);
  assert.ok(cfrHaccpRules.filter((r) => r.profile === 'FDA_120').length >= 14);
  assert.ok(cfrHaccpRules.filter((r) => r.profile === 'FSIS_417').length >= 14);
});

test('evaluateCfrRule 状态机：未核实/版本或快照不符不判 PASS 或 FAIL，已核实证据才驱动结论', () => {
  const r = cfrHaccpRules.find((x) => x.id === 'SH-04')!; // 有书面HACCP计划 前提 + 5 项 need
  const base: CfrRuleContext = {
    scope: '产品A · 美国市场',
    asOf: '2026-12-16',
    profile: 'FDA_123',
    edition: '21 CFR Part 123 @ 2026-12-16',
    applicable: ev(true, 'scope#1'),
    versionEvidence: ev(true, 'ver#1'),
    complete: true,
    facts: {
      '有书面HACCP计划': ev(true, 'plan#1'),
      ...Object.fromEntries(r.need.map((k) => [k, ev(true, `fact#${k}`)])),
    },
  };
  const opts = { verifySnapshot: () => true };
  assert.equal(evaluateCfrRule(r.id, base, opts).state, 'PASS');
  assert.equal(evaluateCfrRule(r.id, base, opts).previewOnly, true);

  // Missing or unverified provenance -> UNKNOWN RG-01
  const noVer = evaluateCfrRule(r.id, { ...base, versionEvidence: undefined }, opts);
  assert.equal(noVer.state, 'UNKNOWN');
  assert.match(noVer.reason, /RG-01/);
  assert.equal(
    evaluateCfrRule(r.id, { ...base, versionEvidence: { value: true, anchor: 'x', verified: false } }, opts).state,
    'UNKNOWN',
  );
  assert.equal(
    evaluateCfrRule(r.id, { ...base, edition: '21 CFR Part 123 @ 2026-01-01' }, opts).state,
    'UNKNOWN',
  );

  // Bad snapshot -> UNKNOWN RG-02
  const badSnap = evaluateCfrRule(r.id, base, { verifySnapshot: () => false });
  assert.equal(badSnap.state, 'UNKNOWN');
  assert.match(badSnap.reason, /RG-02/);

  // Excluded applicability -> NOT_APPLICABLE
  assert.equal(evaluateCfrRule(r.id, { ...base, applicable: ev(false, 'ex#1') }, opts).state, 'NOT_APPLICABLE');

  // Guard pending vs guard false
  const guardPending = evaluateCfrRule(r.id, { ...base, facts: {} }, opts);
  assert.equal(guardPending.state, 'UNKNOWN');
  assert.match(guardPending.reason, /触发条件待核/);
  const guardFalse = evaluateCfrRule(r.id, { ...base, facts: { '有书面HACCP计划': ev(false, 'p#0') } }, opts);
  assert.equal(guardFalse.state, 'NOT_APPLICABLE');

  // complete !== true blocks FAIL and PASS
  const incomplete = evaluateCfrRule(
    r.id,
    { ...base, complete: false, facts: { ...base.facts, [r.need[0]]: ev(false, 'neg#1') } },
    opts,
  );
  assert.equal(incomplete.state, 'UNKNOWN');

  // Verified negative need with complete=true -> FAIL, lists only absent items
  const failed = evaluateCfrRule(
    r.id,
    { ...base, facts: { ...base.facts, [r.need[0]]: ev(false, 'neg#1'), [r.need[1]]: ev(false, 'neg#2'), [r.need[2]]: undefined } },
    opts,
  );
  assert.equal(failed.state, 'FAIL');
  assert.deepEqual(failed.fields, [r.need[0], r.need[1]]);
  assert.ok(failed.anchors.includes('neg#1'));

  // Verified true need missing others -> UNKNOWN 补充证据
  const missingSome = evaluateCfrRule(r.id, { ...base, facts: { ...base.facts, [r.need[2]]: undefined } }, opts);
  assert.equal(missingSome.state, 'UNKNOWN');
  assert.match(missingSome.reason, /补充证据/);
});

test('专项法规范围相关性：自动识别水产/果汁/肉禽，境内默认不套美国法规，显式指定可作对标核对', () => {
  const usScope = { market: '美国市场', asOf: '2026-12-16' };
  const cnScope = { market: '中国境内', asOf: '2026-12-16' };

  const usFish = buildCfrProfileSummaries(usScope, '冷冻三文鱼排');
  const relIds = (rows: { id: string; relevant: boolean }[]) => rows.filter((r) => r.relevant).map((r) => r.id);
  assert.deepEqual(relIds(usFish), ['FDA_123']);

  const usJuice = buildCfrProfileSummaries(usScope, 'NFC 鲜榨橙汁');
  assert.deepEqual(relIds(usJuice), ['FDA_120']);

  const usPork = buildCfrProfileSummaries(usScope, '猪后腿肉');
  assert.deepEqual(relIds(usPork), ['FSIS_417']);

  assert.deepEqual(relIds(buildCfrProfileSummaries(cnScope, '冷冻三文鱼排')), []);

  const explicit123 = buildCfrProfileSummaries({ ...cnScope, regime: 'FDA123' }, '苹果汁');
  assert.deepEqual(relIds(explicit123), ['FDA_123']);
  assert.match(explicit123.find((p) => p.id === 'FDA_123')!.checks[0], /仅按显式选择作专项\/对标核对/);
  assert.match(explicit123.find((p) => p.id === 'FDA_123')!.checks[0], /SHA-256 校验通过/);

  const allCn = buildCfrProfileSummaries({ ...cnScope, regime: 'ALL' }, '矿泉水');
  assert.deepEqual(relIds(allCn), ['FDA_123', 'FDA_120', 'FSIS_417']);
});

test('知识检索与监管范围新下拉选项可用', () => {
  assert.ok(searchCfrHaccpSections().total > 0);
  const fiveLog = searchCfrHaccpSections({ part: '120', q: '5-log' });
  assert.ok(fiveLog.total >= 1 && fiveLog.items.some((s) => s.num === '120.24'));
  const s1236 = searchCfrHaccpSections({ q: '123.6' });
  assert.ok(s1236.items.some((s) => s.citation === '§123.6'));
  const rulesOnly417 = searchCfrHaccpSections({ part: '417' });
  assert.ok(rulesOnly417.items.every((s) => s.part === '417'));

  for (const code of ['FDA123', 'FDA120', 'FSIS417']) {
    assert.ok(scopeOptions.regime.includes(code as never), `${code} in scopeOptions`);
    assert.equal(scopeSchema.safeParse({ regime: code }).success, true, code);
    assert.ok(scopeOptionLabel('regime', code).includes('Part'));
    assert.ok(scopeHints({ market: '中国境内', regime: code }).reason.includes('专项法规核对'));
  }
});

// Keep a typed alias to guard against typos in rule list reference.
type _UnusedGuard = CfrProfileId;
