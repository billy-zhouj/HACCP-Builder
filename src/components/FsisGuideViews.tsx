'use client';

import { useEffect, useMemo, useState } from 'react';
import type { FsisGuideTreePayload, KnowledgeItem } from '@/domain/knowledge/knowledgeCatalog';

type FsisView = { kind: 'FSIS'; unitKey: string; sectionId: string | null };

function anchorTarget(anchor: string): { part: string; id: string } {
  const part = anchor.startsWith('416.') ? '416' : '417';
  return { part, id: `cfr-${part}-${anchor}` };
}

export function FsisGuideBrowseView({
  view,
  tree,
  detail,
  loading,
  onOpenUnit,
  onOpenRegSection,
  onOpenMatrix,
}: {
  view: FsisView;
  tree: FsisGuideTreePayload | null;
  detail: KnowledgeItem | undefined;
  loading: boolean;
  onOpenUnit: (unitKey: string, sectionId?: string | null) => void;
  onOpenRegSection: (part: string, sectionId: string) => void;
  onOpenMatrix: () => void;
}) {
  const [filter, setFilter] = useState('');
  useEffect(() => setFilter(''), [view.unitKey]);

  const filteredUnits = useMemo(() => {
    if (!tree) return [];
    const kw = filter.trim().toLowerCase();
    if (!kw) return tree.units;
    return tree.units.filter(
      (u) =>
        u.code.toLowerCase().includes(kw) ||
        u.titleZh.toLowerCase().includes(kw) ||
        u.titleEn.toLowerCase().includes(kw) ||
        String(u.firstPage) === kw,
    );
  }, [tree, filter]);

  if (!tree) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        正在加载 USDA FSIS 肉禽指南全文目录…
      </div>
    );
  }

  if (view.unitKey === 'OVERVIEW') {
    return (
      <div className="space-y-4">
        <section className="rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">USDA FSIS 指南 · 非约束性参考</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">2018 年 3 月版</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">快照日期 {tree.snapshotDate}</span>
          </div>
          <h2 className="mt-2 text-lg font-bold text-slate-900">FSIS 肉禽危害与控制指南（2018-03）· 官方快照全文库</h2>
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">{tree.noticeZh}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="全文单元" value={`${tree.units.length} 个`} />
            <Stat label="PDF 总页数" value={`${tree.pageCount} 页`} />
            <Stat label="原文段落" value={`${tree.totalParagraphs} 段`} />
            <Stat label="工序矩阵" value="47 组 / 145 行" />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <a href={tree.guideUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
              FSIS 指南链接（本地副本未与官网逐字节比对） ↗
            </a>
            <button type="button" onClick={onOpenMatrix} className="font-medium text-brand-700 underline">
              打开 FSIS 工序矩阵（47 组 / 145 行 / 235 问） →
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            与 9 CFR Part 416 / 417 法规正文区分：本指南面向 FSIS 检查人员核查参考，不具法律强制力，也不自动决定危害显著性、CCP 或 OPRP；矩阵中 “No common hazard” 仅为原表措辞，不等于排除危害。
          </p>
          <details className="mt-2 text-[11px] text-slate-500">
            <summary className="cursor-pointer">来源、哈希与使用边界</summary>
            <p className="mt-1 leading-relaxed">{tree.copyrightPolicy}</p>
            <p className="mt-1 break-all font-mono">PDF: {tree.pdfFile} · SHA-256 {tree.pdfSha256}</p>
            <p className="break-all font-mono">text SHA-256: {tree.textSha256} · index SHA-256: {tree.indexSha256} · version {tree.version}</p>
          </details>
        </section>

        <div className="grid gap-3 lg:grid-cols-2">
          {tree.units.map((u) => (
            <article key={u.unitId} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-medium text-amber-800">非约束性指南 · {u.code}</span>
                  <span>{u.pageCount} PDF 页 · {u.paragraphCount} 段</span>
                </div>
                <h3 className="mt-1 text-sm font-bold text-slate-900">{u.titleZh}</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">{u.titleEn}</p>
                <p className="mt-2 text-xs leading-relaxed text-slate-700">{u.methodNoteZh}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {u.cfrAnchors.slice(0, 4).map((a) => {
                    const target = anchorTarget(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => onOpenRegSection(target.part, target.id)}
                        title={`打开 9 CFR §${a} 法规正文`}
                        className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 hover:bg-sky-100"
                      >
                        9 CFR §{a} ↗
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                <span className="text-[11px] text-slate-500">PDF p.{u.firstPage}–{u.lastPage}</span>
                <button
                  type="button"
                  onClick={() => onOpenUnit(u.unitId, null)}
                  className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                >
                  进入本单元全文阅读 →
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    );
  }

  const unit = tree.units.find((u) => u.unitId === view.unitKey) ?? tree.units[0];
  const unitIdx = tree.units.findIndex((u) => u.unitId === unit.unitId);
  const currentSec = unit.sections.find((s) => s.id === view.sectionId) ?? unit.sections[0];

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">USDA FSIS 指南 · 非约束性参考</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">{unit.code} · {unit.pageCount} PDF 页 · {unit.paragraphCount} 段</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">快照日期 {tree.snapshotDate}</span>
          </div>
          <select
            value={unit.unitId}
            onChange={(e) => onOpenUnit(e.target.value, null)}
            aria-label="切换 FSIS 指南单元"
            className="max-w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 sm:max-w-xs"
          >
            {tree.units.map((u) => (
              <option key={u.unitId} value={u.unitId}>{u.shortLabelZh}</option>
            ))}
          </select>
        </div>
        <h2 className="mt-2 text-base font-bold text-slate-900 sm:text-lg">{unit.titleZh}</h2>
        <p className="mt-0.5 text-xs text-slate-500">{unit.titleEn}</p>
        <p className="mt-2.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
          <strong className="text-slate-900">本单元方法导读（中文辅助，非官方译文）：</strong>{unit.methodNoteZh}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
          <a href={tree.guideUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">FSIS 指南链接 ↗</a>
          <button type="button" onClick={onOpenMatrix} className="text-brand-700 underline">FSIS 工序矩阵（145 行）→</button>
          <span className="text-slate-500">对应法规条款核对：</span>
          {unit.cfrAnchors.slice(0, 5).map((a) => {
            const target = anchorTarget(a);
            return (
              <button
                key={a}
                type="button"
                onClick={() => onOpenRegSection(target.part, target.id)}
                className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
              >
                §{a} 正文 →
              </button>
            );
          })}
        </div>
        <details className="mt-2 text-[11px] text-slate-500">
          <summary className="cursor-pointer">来源哈希与文件指纹（SHA-256）</summary>
          <p className="mt-1 break-all font-mono">PDF SHA-256: {tree.pdfSha256}</p>
          <p className="break-all font-mono">text SHA-256: {tree.textSha256} · index SHA-256: {tree.indexSha256} · PDF {tree.pageCount} 页</p>
        </details>
      </section>

      <div className="grid items-start gap-4 md:grid-cols-[236px_minmax(0,1fr)]">
        <aside className="rounded-xl border border-slate-200 bg-white p-3 md:sticky md:top-4">
          <p className="text-xs font-semibold text-slate-800">指南单元导航（{tree.units.length}）</p>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="筛选编号/中英标题/页码…"
            className="mt-2 w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs focus:bg-white focus:outline-none"
          />
          <select
            value={unit.unitId}
            onChange={(e) => onOpenUnit(e.target.value, null)}
            className="mt-2 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs md:hidden"
            aria-label="选择单元"
          >
            {filteredUnits.map((u) => (
              <option key={u.unitId} value={u.unitId}>{u.shortLabelZh}</option>
            ))}
          </select>
          <div className="mt-2 hidden max-h-[62vh] space-y-0.5 overflow-y-auto pr-1 md:block">
            {filteredUnits.map((u) => {
              const active = u.unitId === unit.unitId;
              return (
                <button
                  key={u.unitId}
                  type="button"
                  title={`${u.titleZh}（PDF p.${u.firstPage}–${u.lastPage}）`}
                  onClick={() => onOpenUnit(u.unitId, null)}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-[11px] leading-snug ${
                    active ? 'bg-brand-600 font-medium text-white' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="line-clamp-2">{u.shortLabelZh}</span>
                  <span className={`shrink-0 text-[10px] ${active ? 'text-white/80' : 'text-slate-400'}`}>{u.paragraphCount}</span>
                </button>
              );
            })}
            {filteredUnits.length === 0 && <p className="px-1 py-2 text-[11px] text-slate-400">无匹配单元（也可用页面顶部全库搜索跨单元检索）。</p>}
          </div>
        </aside>

        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>第 {unitIdx + 1} / {tree.units.length} 单元 · PDF 第 {currentSec.pdfPageStart}–{currentSec.pdfPageEnd} 页</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={unitIdx <= 0}
                onClick={() => onOpenUnit(tree.units[unitIdx - 1].unitId, null)}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                ← 上一单元
              </button>
              <button
                type="button"
                disabled={unitIdx >= tree.units.length - 1}
                onClick={() => onOpenUnit(tree.units[unitIdx + 1].unitId, null)}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                下一单元 →
              </button>
            </div>
          </div>
          <h3 className="mt-2 text-base font-bold leading-snug text-slate-900">{unit.titleZh}</h3>
          <p className="mt-0.5 text-xs text-slate-500">{currentSec.headingEn}</p>
          <p className="mt-1 text-[11px] text-amber-800">原文性质：USDA FSIS 指南（非约束性参考，非 9 CFR 416/417 法规正文） · 快照日期 {tree.snapshotDate}</p>

          <div className="mt-4 border-t border-slate-100 pt-4">
            {loading && !detail && <p className="text-xs text-slate-500">正在加载本单元英文原文…</p>}
            {detail?.paragraphs?.map((block, i) => {
              const m = block.match(/^\[PDF p\.(\d+)\]\s*([\s\S]*)$/);
              const pg = m ? m[1] : '';
              const body = m ? m[2] : block;
              return (
                <div key={i} className="mb-4">
                  {pg && (
                    <span className="mb-1 inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 ring-1 ring-sky-100">
                      PDF p.{pg}
                    </span>
                  )}
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-800">{body}</p>
                </div>
              );
            })}
            {!loading && detail && !(detail.paragraphs?.length) && (
              <p className="text-xs text-slate-500">当前单元暂无正文段落。</p>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <span>以上为 FSIS 指南 PDF 的英文原文快照（纯文本提取），非强制法规正文；表格与项目符号版式可能不完整，理解有疑义请核对官方 PDF 原件。</span>
            {unit.cfrAnchors[0] && (() => {
              const target = anchorTarget(unit.cfrAnchors[0]);
              return (
                <button
                  type="button"
                  onClick={() => onOpenRegSection(target.part, target.id)}
                  className="font-medium text-brand-700 underline"
                >
                  对照 9 CFR §{unit.cfrAnchors[0]} 强制条款 →
                </button>
              );
            })()}
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="mt-0.5 text-sm font-bold text-slate-900">{value}</p>
    </div>
  );
}
