'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  PROCESS_HAZARD_TOPIC_LINKS,
  type App1MatrixGroupData,
  type App1MatrixPayload,
  type App1MatrixRowData,
  type FsisMatrixGroupData,
  type FsisMatrixPayload,
  type FsisMatrixRowData,
} from '@/domain/knowledge/knowledgeCatalog';

const APP1_GROUP_TYPE_LABEL: Record<App1MatrixGroupData['hazardKind'], string> = {
  biological: '生物性危害',
  chemical: '化学性危害',
};

let app1Cache: Promise<App1MatrixPayload> | null = null;
let fsisCache: Promise<FsisMatrixPayload> | null = null;

function fetchJsonOnce<T>(url: string, slot: 'app1' | 'fsis'): Promise<T> {
  if (slot === 'app1') {
    if (!app1Cache) {
      app1Cache = fetch(url, { cache: 'no-store' })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json() as Promise<App1MatrixPayload>;
        })
        .catch((e) => {
          app1Cache = null;
          throw e;
        });
    }
    return app1Cache as Promise<T>;
  }
  if (!fsisCache) {
    fsisCache = fetch(url, { cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json() as Promise<FsisMatrixPayload>;
      })
      .catch((e) => {
        fsisCache = null;
        throw e;
      });
  }
  return fsisCache as Promise<T>;
}

function cleanInlineFootnote(s: string): string {
  return s.replace(/([A-Za-z)])[1-9](?=\s|$|[,.()/])/g, '$1');
}

function markParts(token: string): { base: string; sup: string } {
  const m = token.match(/^(X)(\d+)$/);
  return m ? { base: m[1], sup: m[2] } : { base: token, sup: '' };
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-bold text-slate-900">{value}</p>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

/* ================= Appendix 1 食品组危害矩阵 ================= */

export function App1HazardMatrixView({
  initialGroupCode,
  onOpenPchfTopic,
}: {
  initialGroupCode?: string;
  onOpenPchfTopic: (unitKey: string, sectionId: string) => void;
}) {
  const [data, setData] = useState<App1MatrixPayload | null>(null);
  const [err, setErr] = useState('');
  const initialGroup = (initialGroupCode || '1A').toUpperCase();
  const [groupCode, setGroupCode] = useState(initialGroup);
  const [kindTab, setKindTab] = useState<'biological' | 'chemical'>(
    initialGroup.startsWith('2') ? 'chemical' : 'biological',
  );
  const [rowFilter, setRowFilter] = useState('');
  const [showOnlyMarked, setShowOnlyMarked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchJsonOnce<App1MatrixPayload>('/api/knowledge/catalog?app1Matrix=1', 'app1')
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setErr('附录 1 食品组矩阵数据加载失败，请刷新重试。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Reset internal filters when navigated from outside with a specific group.
  useEffect(() => {
    const target = (initialGroupCode || '').toUpperCase();
    if (target) {
      setGroupCode(target);
      setKindTab(target.startsWith('2') ? 'chemical' : 'biological');
    }
    setRowFilter('');
    setShowOnlyMarked(false);
  }, [initialGroupCode]);

  const group = useMemo(
    () => data?.groups.find((g) => g.code === groupCode) ?? data?.groups[0] ?? null,
    [data, groupCode],
  );

  const groupRows = useMemo(() => {
    if (!data || !group || group.mode !== 'matrix') return [];
    const ids = new Set(group.rowIds);
    const q = rowFilter.trim().toLowerCase();
    return data.rows.filter((r) => {
      if (!ids.has(r.id)) return false;
      if (showOnlyMarked && Object.keys(r.marks).length === 0) return false;
      if (!q) return true;
      const hay = `${r.categoryEn} ${r.subcategoryEn} ${r.storageEn} ${r.commentsEn} ${Object.entries(r.marks)
        .map(([c, v]) => `${c} ${group.columnZh[c] ?? ''} ${v}`)
        .join(' ')}`.toLowerCase();
      return q.split(/\s+/).every((tok) => hay.includes(tok));
    });
  }, [data, group, rowFilter, showOnlyMarked]);

  const citedFootnotes = useMemo(() => {
    if (!group) return [];
    const keys = new Set<string>();
    for (const r of groupRows) {
      for (const tok of Object.values(r.marks)) {
        const sup = markParts(tok).sup;
        if (sup) keys.add(sup);
      }
    }
    return Array.from(keys).sort((a, b) => Number(a) - Number(b));
  }, [group, groupRows]);

  function jumpTable(code: string) {
    if (!data) return;
    const target = data.groups.find((g) => g.code === code);
    if (!target) return;
    setKindTab(target.hazardKind);
    setGroupCode(target.code);
    setRowFilter('');
    setShowOnlyMarked(false);
  }

  const letters = Array.from({ length: 16 }, (_, i) => String.fromCharCode(65 + i));
  const officialTableSectionId = kindTab === 'biological' ? 'pchf-app1-35-a1.10' : 'pchf-app1-36-a1.11';

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">
              食品组危害矩阵（PCHF 附录 1 · 16 大食品组）
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              原料/食品亚类 → 生物性危害（表 1A–1P）与化学性危害（表 2A–2P）标记 + 脚注全文 + 官方 PDF 页码。非原料亚类的过程/设施危害请见左侧“工艺与设施危害参考”。
            </p>
          </div>
          {data && (
            <a
              href={data.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              官方 Appendix 1 PDF ↗
            </a>
          )}
        </div>

        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
          <p className="font-semibold">非约束性草案边界（务必先读）：</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li>
              来源为 FDA 官网 Appendix 1 官方 PDF（复制日期 {data?.snapshotDate ?? '2026-12-30'}），属于 <strong>Draft Guidance（草案，非约束性建议，Not for Implementation）</strong>，与 21 CFR Part 117 强制法规正文区分。
            </li>
            <li><strong>X 标记不等于显著危害</strong>，空白格不等于排除危害；本视图不预填严重度/可能性（S/L），也不自动判 CCP/OPRP。</li>
            <li>原料自身风险与加工/设施引入的风险是两回事；表格中的 0 个 X 标记行仅表示该表未给该亚类标 X，仍需按工艺与来源评估。</li>
          </ul>
        </div>

        {data && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="食品组（1A–1P / 2A–2P）" value={data.groupCount} hint="28 张矩阵表 + 4 组叙述说明" />
            <Stat label="原料/食品亚类行" value={data.rowCount} hint="生物 183 行 · 化学 35 行" />
            <Stat label="X 危害标记总数" value={data.markCount} hint="含上标脚注号的 X1 等标记" />
            <Stat label="表下脚注原文" value={data.footnoteCount} hint="点击 X 上标可定位对应脚注" />
          </div>
        )}
      </section>

      {err && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>
      )}
      {!data && !err && (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">正在加载附录 1 矩阵数据…</div>
      )}

      {data && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-1">
              {(['biological', 'chemical'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setKindTab(k);
                    const nextLetter = group?.letter ?? 'A';
                    const next = data.groups.find((g) => g.letter === nextLetter && g.hazardKind === k);
                    if (next) setGroupCode(next.code);
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    kindTab === k ? 'bg-white text-brand-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {k === 'biological' ? '生物性危害表（1A–1P）' : '化学性危害表（2A–2P）'}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onOpenPchfTopic('app1', officialTableSectionId)}
              className="rounded-md border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100"
            >
              在 PCHF 全文阅读器打开官方表格原文（{kindTab === 'biological' ? 'A1.10' : 'A1.11'}）→
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
            {letters.map((letter) => {
              const g = data.groups.find((x) => x.letter === letter && x.hazardKind === kindTab);
              if (!g) return null;
              const active = group?.code === g.code;
              return (
                <button
                  key={g.code}
                  type="button"
                  onClick={() => jumpTable(g.code)}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs leading-snug transition-colors ${
                    active
                      ? 'border-brand-500 bg-brand-50 font-semibold text-brand-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="mr-1 font-bold">{g.code}</span>{' '}
                  {g.foodGroupZh}
                  <span className={`mt-0.5 block text-[10px] font-normal ${active ? 'text-brand-700' : 'text-slate-400'}`}>
                    {g.mode === 'matrix' ? `${g.rowCount} 行 · ${g.markCount} 标记` : '叙述说明（无独立 X 表）'}
                  </span>
                </button>
              );
            })}
          </div>

          {group && <App1SelectedGroup
            key={group.code}
            group={group}
            groupRows={groupRows}
            citedFootnotes={citedFootnotes}
            rowFilter={rowFilter}
            setRowFilter={setRowFilter}
            showOnlyMarked={showOnlyMarked}
            setShowOnlyMarked={setShowOnlyMarked}
            onJumpTable={jumpTable}
            onOpenPchfTopic={onOpenPchfTopic}
          />}
        </section>
      )}
    </div>
  );
}

function App1SelectedGroup({
  group,
  groupRows,
  citedFootnotes,
  rowFilter,
  setRowFilter,
  showOnlyMarked,
  setShowOnlyMarked,
  onJumpTable,
  onOpenPchfTopic,
}: {
  group: App1MatrixGroupData;
  groupRows: App1MatrixRowData[];
  citedFootnotes: string[];
  rowFilter: string;
  setRowFilter: (v: string) => void;
  showOnlyMarked: boolean;
  setShowOnlyMarked: (v: boolean) => void;
  onJumpTable: (code: string) => void;
  onOpenPchfTopic: (unitKey: string, sectionId: string) => void;
}) {
  const isMatrix = group.mode === 'matrix';
  return (
    <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-brand-50 px-2 py-0.5 text-xs font-bold text-brand-800">{group.tableLabel}</span>
            <h3 className="text-sm font-bold text-slate-900 sm:text-base">
              {group.code} {group.foodGroupZh}（{APP1_GROUP_TYPE_LABEL[group.hazardKind]}）
            </h3>
            <span className="text-xs text-slate-500">
              官方 PDF 第 {group.pdfFirst}{group.pdfLast !== group.pdfFirst ? `–${group.pdfLast}` : ''} 页
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{group.tableTitleEn}</p>
        </div>
        <button
          type="button"
          onClick={() => onOpenPchfTopic('app1', group.hazardKind === 'biological' ? 'pchf-app1-35-a1.10' : 'pchf-app1-36-a1.11')}
          className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
        >
          对照官方快照英文原文（{group.hazardKind === 'biological' ? 'A1.10' : 'A1.11'}）→
        </button>
      </div>

      {!isMatrix ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-blue-100 bg-blue-50/60 p-3 text-xs leading-relaxed text-blue-950">
            该食品组在附录 1 中<strong>没有独立的 X 标记矩阵表</strong>，而是以英文叙述说明指引查阅配料/关联食品组表。叙述原文如下：
          </div>
          <div className="space-y-2 rounded-lg bg-slate-50 p-4 text-xs leading-relaxed text-slate-800">
            {group.narrativeEn.map((p, i) => (
              <p key={i} className={p.startsWith('•') ? 'pl-3' : ''}>{p}</p>
            ))}
          </div>
          {group.relatedTableCodes.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700">原文提到的相关表格（点击直接跳转对应矩阵）：</p>
              <div className="flex flex-wrap gap-2">
                {group.relatedTableCodes.map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onJumpTable(code)}
                    className="rounded-md border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-100"
                  >
                    Table {code} →
                  </button>
                ))}
              </div>
            </div>
          )}
          {Object.keys(group.footnotes).length > 0 && (
            <App1FootnoteList footnotes={group.footnotes} groupCode={group.code} cited={[]} />
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={rowFilter}
                onChange={(e) => setRowFilter(e.target.value)}
                placeholder="过滤本组亚类、储藏条件、备注或危害（如 milk / cheese）…"
                aria-label="过滤本组亚类行"
                className="w-72 max-w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs focus:border-brand-500 focus:outline-none"
              />
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input type="checkbox" checked={showOnlyMarked} onChange={(e) => setShowOnlyMarked(e.target.checked)} />
                仅显示至少有一个 X 的行
              </label>
            </div>
            <p className="text-xs text-slate-500">
              显示 {groupRows.length} / {group.rowCount} 行 · 横向滑动查看全部 {group.columns.length} 个危害列
            </p>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-max border-collapse text-left text-xs">
              <thead>
                <tr className="bg-slate-50 text-slate-700">
                  <th className="sticky left-0 z-10 w-32 min-w-32 max-w-32 border-b border-r border-slate-200 bg-slate-50 px-2 py-2 font-semibold">
                    Category 类别
                  </th>
                  <th className="w-10 min-w-10 border-b border-r border-slate-200 px-2 py-2 font-semibold">#</th>
                  <th className="sticky z-10 w-64 min-w-64 max-w-64 border-b border-r border-slate-200 bg-slate-50 px-2 py-2 font-semibold" style={{ left: '8rem' }}>
                    Subcategory 亚类
                  </th>
                  {group.columns.map((col) => (
                    <th key={col} title={col} className="min-w-20 max-w-24 border-b border-r border-slate-100 bg-slate-50 px-2 py-2 align-bottom font-semibold text-slate-800">
                      <span className="block">{group.columnZh[col] ?? col}</span>
                      <span className="mt-0.5 block break-words text-[10px] font-normal leading-tight text-slate-500">{col}</span>
                    </th>
                  ))}
                  <th className="min-w-28 border-b border-r border-slate-200 px-2 py-2 font-semibold">储藏条件</th>
                  <th className="min-w-40 border-b border-r border-slate-200 px-2 py-2 font-semibold">原表备注 Comments</th>
                </tr>
              </thead>
              <tbody>
                {groupRows.map((r) => {
                  const subClean = cleanInlineFootnote(r.subcategoryEn);
                  const catClean = cleanInlineFootnote(r.categoryEn);
                  return (
                    <tr key={r.id} className="odd:bg-white even:bg-slate-50/40 hover:bg-amber-50/40">
                      <td className="sticky left-0 z-10 w-32 max-w-32 border-b border-r border-slate-200 bg-white px-2 py-2 align-top text-[11px] text-slate-600" title={r.categoryEn}>
                        {catClean}
                      </td>
                      <td className="w-10 border-b border-r border-slate-100 px-2 py-2 align-top font-medium text-slate-700">{r.number}</td>
                      <td className="sticky w-64 max-w-64 border-b border-r border-slate-200 bg-white px-2 py-2 align-top font-medium text-slate-900" style={{ left: '8rem' }} title={r.subcategoryEn}>
                        {subClean}
                        <span className="ml-1 block text-[10px] font-normal text-slate-400">PDF p.{r.pdfPage} · {r.id}</span>
                      </td>
                      {group.columns.map((col) => {
                        const tok = r.marks[col];
                        if (!tok) {
                          return <td key={col} className="border-b border-r border-slate-50 px-1 py-2 text-center text-slate-300">·</td>;
                        }
                        const parts = markParts(tok);
                        const fnText = parts.sup ? group.footnotes[parts.sup] : undefined;
                        return (
                          <td key={col} className="border-b border-r border-slate-100 px-1 py-2 text-center">
                            {parts.sup ? (
                              <button
                                type="button"
                                title={fnText ? `脚注 ${parts.sup}：${fnText}` : `标记 ${tok}`}
                                onClick={() => {
                                  document.getElementById(`app1-fn-${group.code}-${parts.sup}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }}
                                className="inline-flex items-baseline rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900 hover:bg-amber-200"
                              >
                                {parts.base}
                                <sup className="ml-0.5 text-[10px] text-amber-700 underline">{parts.sup}</sup>
                              </button>
                            ) : (
                              <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-900" title={`${col}：X 标记（不等于显著危害判定）`}>X</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="max-w-36 border-b border-r border-slate-100 px-2 py-2 align-top text-[11px] text-slate-600">{r.storageEn || '—'}</td>
                      <td className="max-w-64 border-b border-r border-slate-100 px-2 py-2 align-top text-[11px] leading-relaxed text-slate-600">{r.commentsEn || '—'}</td>
                    </tr>
                  );
                })}
                {groupRows.length === 0 && (
                  <tr>
                    <td colSpan={5 + group.columns.length} className="px-4 py-8 text-center text-slate-500">当前过滤条件下没有匹配行。</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="rounded-lg bg-amber-50/60 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
            图例：X = 原表 X 标记；X 右上标数字 = 对应脚注号（点击上标徽标跳转下方脚注原文）。<strong>空白/“·”不等于排除危害</strong>；标记本身也不预填 S/L、不自动判 CCP/OPRP。
          </div>

          <App1FootnoteList footnotes={group.footnotes} groupCode={group.code} cited={citedFootnotes} />
        </>
      )}
    </div>
  );
}

function App1FootnoteList({ footnotes, groupCode, cited }: { footnotes: Record<string, string>; groupCode: string; cited: string[] }) {
  const entries = Object.entries(footnotes).sort(([a], [b]) => Number(a) - Number(b));
  if (entries.length === 0) return null;
  const citedSet = new Set(cited);
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="mb-2 text-xs font-semibold text-slate-800">
        表下脚注原文（共 {entries.length} 条{cited.length ? `，当前可见行引用 ${cited.length} 条` : ''}）
      </p>
      <ol className="space-y-1.5 text-xs leading-relaxed text-slate-700">
        {entries.map(([num, text]) => (
          <li
            key={num}
            id={`app1-fn-${groupCode}-${num}`}
            className={`rounded px-2 py-1 ${citedSet.has(num) ? 'bg-amber-50 text-slate-900 ring-1 ring-amber-200' : ''}`}
          >
            <span className="mr-1.5 font-bold text-slate-900">{num}.</span>
            <span className="text-slate-800">{text}</span>
            {citedSet.has(num) && <span className="ml-2 rounded bg-amber-100 px-1 text-[10px] text-amber-800">当前行引用</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ================= 工艺与设施危害参考（FSIS + PCHF 专题） ================= */

const FSIS_SECTIONS: { key: string; label: string }[] = [
  { key: 'ALL', label: '全部工序组' },
  { key: 'beef', label: '牛屠宰与分割' },
  { key: 'swine', label: '猪屠宰与分割' },
  { key: 'poultry', label: '禽屠宰' },
  { key: 'processing', label: '肉禽加工（非屠宰）' },
];

export function FsisProcessHazardView({
  initialGroupId,
  onOpenPchfTopic,
}: {
  initialGroupId?: string;
  onOpenPchfTopic: (unitKey: string, sectionId: string) => void;
}) {
  const [data, setData] = useState<FsisMatrixPayload | null>(null);
  const [err, setErr] = useState('');
  const [section, setSection] = useState('ALL');
  const [groupId, setGroupId] = useState(initialGroupId || 'FS-34');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchJsonOnce<FsisMatrixPayload>('/api/knowledge/catalog?fsisMatrix=1', 'fsis')
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setErr('FSIS 工序危害矩阵数据加载失败，请刷新重试。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (initialGroupId) {
      setGroupId(initialGroupId);
      setQuery('');
    }
  }, [initialGroupId]);

  const group: FsisMatrixGroupData | undefined = useMemo(() => {
    if (!data) return undefined;
    return data.groups.find((g) => g.id === groupId) ?? data.groups[0];
  }, [data, groupId]);

  const groupById = useMemo(() => new Map((data?.groups ?? []).map((g) => [g.id, g])), [data]);
  const searching = query.trim().length > 0;
  const visibleRows: FsisMatrixRowData[] = useMemo(() => {
    if (!data || !group) return [];
    if (!searching) return data.rows.filter((r) => r.group === group.id);
    const tokens = query.trim().toLowerCase().split(/\s+/);
    return data.rows.filter((r) => {
      if (section !== 'ALL' && r.section !== section) return false;
      const stepLabel = groupById.get(r.group)?.stepZh ?? '';
      const hay = `${stepLabel} ${r.hazardTypeZh} ${r.hazardEn} ${r.controlsBulletsEn.join(' ')} ${r.group}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [data, group, groupById, searching, query, section]);
  const sectionGroups = (data?.groups ?? []).filter((g) => section === 'ALL' || g.section === section);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 sm:text-lg">工艺与设施危害参考（FSIS 工序矩阵 + PCHF 专题直达）</h2>
            <p className="mt-1 text-xs text-slate-600">
              FSIS 47 个屠宰/加工工序组（145 行潜在危害与控制措施参考 + 235 条建议核查问题），配合 PCHF §3.3.4 / §3.3.5 / A1.7 等过程、设施与物理危害章节直达。
            </p>
          </div>
          {data && (
            <a href={data.sourceUrl} target="_blank" rel="noopener noreferrer" className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              FSIS 指南官方链接 ↗
            </a>
          )}
        </div>

        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
          <p className="font-semibold">来源状态如实说明与非约束边界：</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li><strong>来源状态：{data?.originNote ?? '用户提供，检查人员核查参考，不作为企业法规义务，未与官网逐字节比对'}</strong>（本地 PDF SHA-256 与结构化索引 SHA-256 已在生成脚本中锁定校验）。</li>
            <li>FSIS 该指南面向检查人员，举例不构成穷尽危害清单；“No common hazard”仅为原表措辞，<strong>不等于排除危害</strong>。与 9 CFR Part 417 / Part 416 强制法规正文区分。</li>
            <li>本视图<strong>不预填 S/L、不自动判 CCP/OPRP</strong>；是否构成显著危害与企业内部危害分析结论须结合具体产品、配方与现场证据确定。</li>
          </ul>
        </div>

        {data && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="工序组" value={data.groupCount} hint="牛 7 · 猪 9 · 禽 7 · 加工 24" />
            <Stat label="危害—控制参考行" value={data.rowCount} hint="生物 / 化学 / 物理三类" />
            <Stat label="分组建议核查问题" value={data.questionCount} hint="另附 11 条通用核查问题" />
            <Stat label="产品类别说明" value={data.productCategoriesEn.length} hint="加工工序 scope 分类基准" />
          </div>
        )}
      </section>

      {/* PCHF topic shortcuts */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">过程、设施与相关危害 PCHF 专题直达（官方快照英文原文）</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenPchfTopic('app1', 'pchf-app1-35-a1.10')}
              className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
            >
              附录 1 官方表格全文 · A1.10（生物表）→
            </button>
            <button
              type="button"
              onClick={() => onOpenPchfTopic('app1', 'pchf-app1-36-a1.11')}
              className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
            >
              A1.11（化学表）→
            </button>
          </div>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PROCESS_HAZARD_TOPIC_LINKS.map((l) => (
            <button
              key={l.sectionId}
              type="button"
              onClick={() => onOpenPchfTopic(l.unitKey, l.sectionId)}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:border-brand-300 hover:bg-brand-50/50"
            >
              <span className="block text-xs font-semibold text-brand-900">{l.label} →</span>
              <span className="mt-1 block text-[11px] leading-relaxed text-slate-600">{l.hint}</span>
            </button>
          ))}
        </div>
      </section>

      {err && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>
      )}
      {!data && !err && (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">正在加载 FSIS 工序矩阵数据…</div>
      )}

      {data && group && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {FSIS_SECTIONS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => {
                    setSection(s.key);
                    setQuery('');
                    if (s.key !== 'ALL' && group.section !== s.key) {
                      const first = data.groups.find((g) => g.section === s.key);
                      if (first) setGroupId(first.id);
                    }
                  }}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium ${
                    section === s.key ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <select
              value={group.id}
              aria-label="选择 FSIS 工序组"
              onChange={(e) => {
                setGroupId(e.target.value);
                setQuery('');
                const g = data.groups.find((x) => x.id === e.target.value);
                if (g) setSection(g.section);
              }}
              className="max-w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
            >
              {data.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  [{g.id}] {g.sectionZh} · {g.stepZh}（PDF {g.pdfFirst}{g.pdfLast !== g.pdfFirst ? `–${g.pdfLast}` : ''} 页）
                </option>
              ))}
            </select>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="跨工序搜索 145 行危害/控制原文（如 cooling / metal / allergen / Salmonella）…"
              aria-label="跨工序搜索危害与控制"
              className="w-full max-w-lg rounded-md border border-slate-300 px-3 py-1.5 text-xs focus:border-brand-500 focus:outline-none"
            />
            {searching && (
              <button type="button" onClick={() => setQuery('')} className="text-xs text-brand-700 underline">
                清除搜索，回到所选工序
              </button>
            )}
          </div>

          {!searching && (
            <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">{group.id}</span>
                <h3 className="text-sm font-bold text-slate-900 sm:text-base">{group.sectionZh} · {group.stepZh}</h3>
                <span className="text-xs text-slate-500">PDF 第 {group.pdfFirst}{group.pdfLast !== group.pdfFirst ? `–${group.pdfLast}` : ''} 页</span>
              </div>
              <p className="text-xs text-slate-600">{group.stepEn}</p>

              {group.scopeEntries.length > 0 && (
                <div className="rounded-lg bg-slate-50 p-3 text-xs">
                  <p className="font-semibold text-slate-700">本组适用的产品类别（指南 product categories）：</p>
                  <div className="mt-2 space-y-2">
                    {group.scopeEntries.map((s, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-1.5">
                        {s.labelEn && <span className="text-[11px] text-slate-500">{s.labelEn}：</span>}
                        {s.categoriesEn.map((c) => (
                          <span key={c} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-800">{c}</span>
                        ))}
                        <span className="text-[10px] text-slate-400">p.{s.pdfPage}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {group.questionsEn.length > 0 && (
                <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3">
                  <p className="text-xs font-semibold text-blue-950">本工序建议核查问题（指南原文 {group.questionsEn.length} 条）：</p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-800">
                    {group.questionsEn.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}

              {group.notes.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <p className="font-semibold text-slate-800">原表脚注/说明：</p>
                  {group.notes.map((n, i) => (
                    <p key={i} className="mt-1 leading-relaxed"><span className="text-slate-400">[p.{n.pdfPage}]</span> {n.textEn}</p>
                  ))}
                </div>
              )}
            </div>
          )}

          {searching && (
            <p className="mt-3 text-xs text-slate-500">
              搜索“{query}”在{section === 'ALL' ? '全部工序' : FSIS_SECTIONS.find((s) => s.key === section)?.label}中命中 {visibleRows.length} / 145 行（含危害或控制要点匹配）：
            </p>
          )}

          <div className="mt-3 space-y-2.5">
            {visibleRows.map((r) => {
              const rg = groupById.get(r.group);
              const hazardBullets = r.hazardCoreEn.split('•').map((s) => s.trim()).filter(Boolean);
              const typeCls =
                r.hazardType === 'Biological'
                  ? 'bg-rose-100 text-rose-900'
                  : r.hazardType === 'Chemical'
                    ? 'bg-amber-100 text-amber-900'
                    : r.hazardType === 'Physical'
                      ? 'bg-sky-100 text-sky-900'
                      : 'bg-slate-100 text-slate-700';
              return (
                <article key={r.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${typeCls}`}>{r.hazardTypeZh || '危害参考'}</span>
                      {searching && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                          [{r.group}] {rg?.stepZh ?? r.group}
                        </span>
                      )}
                      {r.noCommonHazard && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">原文：No common hazard</span>
                      )}
                      {r.sharedRow && (
                        <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-800">控制措施跨行共享</span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400">PDF p.{r.pdfPage} · {r.id}</span>
                  </div>

                  <div className="mt-2 grid gap-3 lg:grid-cols-2">
                    <div className="rounded-md bg-slate-50 p-2.5">
                      <p className="text-[11px] font-semibold text-slate-600">潜在危害（原文）：</p>
                      {r.noCommonHazard ? (
                        <p className="mt-1 text-xs text-slate-700">
                          No common hazard.
                          <span className="mt-0.5 block text-[11px] text-amber-800">注：仅表示该表行未列常见危害，不等于该企业/工序可排除此危害类别。</span>
                        </p>
                      ) : (
                        <ul className="mt-1 space-y-1 text-xs leading-relaxed text-slate-900">
                          {hazardBullets.map((b, i) => (
                            <li key={i} className={b.includes('—') || hazardBullets.length === 1 ? '' : 'pl-1'}>{b}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <div className="rounded-md bg-slate-50 p-2.5">
                      <p className="text-[11px] font-semibold text-slate-600">常见控制措施参考（原文）：</p>
                      {r.controlsBulletsEn.length > 0 ? (
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-800">
                          {r.controlsBulletsEn.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-xs text-slate-500">原表本行未单列控制文字（若为跨行共享控制，请结合上方相邻行的控制栏）。</p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
            <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-800">11 条通用核查问题（通用于屠宰/加工工序，原文）</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-700">
                {data.generalQuestionsEn.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </details>
            <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-slate-800">8 类产品类别口径与来源哈希溯源</summary>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {data.productCategoriesEn.map((c) => (
                  <span key={c} className="rounded bg-white px-2 py-0.5 text-[11px] text-slate-800 ring-1 ring-slate-200">{c}</span>
                ))}
              </div>
              <p className="mt-2 break-all text-[11px] text-slate-500">PDF SHA-256：{data.sourcePdfSha256}</p>
              <p className="mt-0.5 break-all text-[11px] text-slate-500">提取索引 SHA-256：{data.sourceIndexSha256}</p>
            </details>
          </div>
        </section>
      )}
    </div>
  );
}
