'use client';

import { useEffect, useMemo, useState } from 'react';
import type { KnowledgeItem, PchfGuideTreePayload } from '@/domain/knowledge/knowledgeCatalog';

type PchfView = { kind: 'PCHF'; unitKey: string; sectionId: string | null };

export function PchfBrowseView({
  view,
  tree,
  detail,
  loading,
  onOpenUnit,
  onSelectSection,
  onOpenRegSection,
}: {
  view: PchfView;
  tree: PchfGuideTreePayload | null;
  detail: KnowledgeItem | undefined;
  loading: boolean;
  onOpenUnit: (unitKey: string, sectionId?: string | null) => void;
  onSelectSection: (unitKey: string, sectionId: string) => void;
  onOpenRegSection: (part: string, sectionId: string) => void;
}) {
  const [filter, setFilter] = useState('');
  useEffect(() => setFilter(''), [view.unitKey]);
  const activeUnit = tree?.units.find((u) => u.key === view.unitKey) ?? null;
  const filteredSections = useMemo(() => {
    if (!activeUnit) return [];
    const kw = filter.trim().toLowerCase();
    if (!kw) return activeUnit.sections;
    return activeUnit.sections.filter(
      (s) => s.headingEn.toLowerCase().includes(kw) || s.secNum.toLowerCase().includes(kw) || String(s.pdfPageStart) === kw,
    );
  }, [activeUnit, filter]);

  if (!tree) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        正在加载 FDA PCHF 指南官方快照目录…
      </div>
    );
  }

  if (view.unitKey === 'OVERVIEW') {
    return (
      <div className="space-y-4">
        <section className="rounded-xl border border-amber-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">FDA 草案指南 · 非约束性建议</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">复制日期 {tree.snapshotDate}</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Docket {tree.docketNumber}</span>
          </div>
          <h2 className="mt-2 text-lg font-bold text-slate-900">FDA 人类食品预防控制（PCHF）指南 · 官方快照全文库</h2>
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">{tree.overallDraftNotice}</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="已发布官方单元" value={`${tree.units.length} 个`} />
            <Stat label="切片小节" value={`${tree.totalSections} 节`} />
            <Stat label="官方 PDF 总页数" value={`${tree.totalPdfPages} 页`} />
            <Stat label="官网未发布章节" value={`${tree.comingSoon.length} 章 Coming Soon`} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <a href={tree.landingUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
              FDA 官方 PCHF 指南汇总页 ↗
            </a>
            <span>版本性质以官方汇总页及各 PDF 页眉为准（当前全部为草案）。</span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            来源与版权说明：依据 FDA 官网站点政策（Website Policies），www.fda.gov 网站内容除非另有说明外不属于版权保护、属公共领域；FDA 官方建议复制内容时标明复制日期并附回 FDA 来源链接以便使用者核查后续更新，本模块已逐章落实（含 SHA-256 哈希与官方 PDF 链接）。英文正文逐字提取自官方 PDF 并保留 [PDF p.N] 页码标记，中文导读仅作方法理解辅助。
          </p>
        </section>

        <div className="grid gap-3 lg:grid-cols-2">
          {tree.units.map((u) => (
            <article key={u.code} className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-medium text-amber-800">草案指南 · 非约束</span>
                  <span>{u.pageCount} PDF 页 · {u.sectionCount} 小节</span>
                </div>
                <h3 className="mt-1 text-sm font-bold text-slate-900">{u.titleZh}</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">{u.titleEn}</p>
                <p className="mt-2 text-xs leading-relaxed text-slate-700">{u.methodNoteZh}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {u.cfrAnchors.slice(0, 4).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => onOpenRegSection('117', `cfr-117-${a}`)}
                      title={`打开 21 CFR §${a} 法规正文`}
                      className="rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 hover:bg-sky-100"
                    >
                      21 CFR §{a} ↗
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                <div className="flex gap-3">
                  <a href={u.url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">官方 PDF ↗</a>
                  {u.frNoticeUrl && (
                    <a href={u.frNoticeUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline">联邦公报通知 ↗</a>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenUnit(u.key, null)}
                  className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                >
                  进入本章全文阅读 →
                </button>
              </div>
            </article>
          ))}
        </div>

        <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h3 className="text-sm font-semibold text-slate-900">官网尚未发布的章节（{tree.comingSoon.length} 章 Coming Soon，未伪造全文）</h3>
          <ul className="mt-2 grid gap-1.5 text-xs text-slate-700 sm:grid-cols-2">
            {tree.comingSoon.map((c) => (
              <li key={c.num} className="rounded border border-slate-200 bg-white px-3 py-2">· {c.titleZh}</li>
            ))}
          </ul>
          <button type="button" onClick={() => onOpenUnit('__COMING_SOON__', null)} className="mt-3 text-xs font-medium text-brand-700 underline">
            查看未发布章节详细说明 →
          </button>
        </section>
      </div>
    );
  }

  if (view.unitKey === '__COMING_SOON__') {
    return (
      <div className="space-y-4">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">诚实来源边界说明</span>
          <h2 className="mt-2 text-base font-bold text-slate-900">FDA 官网尚未发布的 6 个 PCHF 指南章节（Coming Soon）</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-700">
            截至快照复制日期 {tree.snapshotDate}，FDA 官方 PCHF 指南汇总页对以下 6 章仅列出标题并标注 <code className="rounded bg-slate-100 px-1">(Coming Soon)</code>，没有提供官方 PDF 下载链接。本知识库<strong>只收录 FDA 官网真实存在且经 SHA-256 锁定的官方 PDF 全文</strong>，不从第三方拼凑或虚构这些章节内容。后续 FDA 发布新章后，可用构建脚本 <code className="rounded bg-slate-100 px-1">scripts/build-pchf-guide-knowledge.mjs --download</code> 核对更新。
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr><th className="px-3 py-2">章号</th><th className="px-3 py-2">官方英文标题</th><th className="px-3 py-2">当前状态</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tree.comingSoon.map((c) => (
                  <tr key={c.num}>
                    <td className="px-3 py-2 font-medium text-slate-800">Chapter {c.num}</td>
                    <td className="px-3 py-2 text-slate-700">{c.titleEn}</td>
                    <td className="px-3 py-2 text-amber-800">Coming Soon（官网无 PDF）</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-4 text-xs">
            <a href={tree.landingUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">前往 FDA 官方汇总页查看最新动态 ↗</a>
            <button type="button" onClick={() => onOpenUnit('ch4', null)} className="font-medium text-brand-700 underline">
              时间/温度等过程控制的已有一般讨论见已发布第 4 章 →
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">提示：第 4 章 §4.3.2 已包含时间/温度作为过程控制的一般性说明，可直接在本库阅读第 4 章全文。</p>
        </section>
      </div>
    );
  }

  const unit = activeUnit ?? tree.units[0];
  const currentIdx = Math.max(0, unit.sections.findIndex((s) => s.id === view.sectionId));
  const currentSec = unit.sections[currentIdx] ?? unit.sections[0];

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">FDA 草案指南 · 非约束性建议</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">{unit.pageCount} PDF 页 · {unit.sectionCount} 小节</span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">复制日期 {tree.snapshotDate}</span>
          </div>
          <select
            value={unit.key}
            onChange={(e) => onOpenUnit(e.target.value, null)}
            aria-label="切换 PCHF 章节"
            className="max-w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800 sm:max-w-xs"
          >
            {tree.units.map((u) => (
              <option key={u.key} value={u.key}>{u.shortLabelZh}</option>
            ))}
          </select>
        </div>
        <h2 className="mt-2 text-base font-bold text-slate-900 sm:text-lg">{unit.titleZh}</h2>
        <p className="mt-0.5 text-xs text-slate-500">{unit.titleEn}</p>
        <p className="mt-2.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
          <strong className="text-slate-900">本章方法导读（中文辅助，非官方译文）：</strong>{unit.methodNoteZh}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
          <a href={unit.url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">该章官方 PDF ↗</a>
          <a href={tree.landingUrl} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">官方汇总页 ↗</a>
          {unit.frNoticeUrl && (
            <a href={unit.frNoticeUrl} target="_blank" rel="noopener noreferrer" className="text-slate-600 underline">联邦公报通知 ↗</a>
          )}
          <span className="text-slate-500">对应 21 CFR 强制条款核对：</span>
          {unit.cfrAnchors.slice(0, 5).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onOpenRegSection('117', `cfr-117-${a}`)}
              className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
            >
              §{a} 正文 →
            </button>
          ))}
        </div>
        <details className="mt-2 text-[11px] text-slate-500">
          <summary className="cursor-pointer">来源哈希与文件指纹（SHA-256）</summary>
          <p className="mt-1 break-all font-mono">SHA-256: {unit.sha256} · bytes: {unit.bytes}</p>
        </details>
      </section>

      <div className="grid items-start gap-4 md:grid-cols-[236px_minmax(0,1fr)]">
        {/* Subsection navigator */}
        <aside className="rounded-xl border border-slate-200 bg-white p-3 md:sticky md:top-4">
          <p className="text-xs font-semibold text-slate-800">本章小节导航（{unit.sections.length}）</p>
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="筛选编号/英文标题/页码…"
            className="mt-2 w-full rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs focus:bg-white focus:outline-none"
          />
          <select
            value={currentSec.id}
            onChange={(e) => onSelectSection(unit.key, e.target.value)}
            className="mt-2 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs md:hidden"
            aria-label="选择小节"
          >
            {filteredSections.map((s) => (
              <option key={s.id} value={s.id}>{s.secNum} · {s.headingEn.slice(0, 40)}</option>
            ))}
          </select>
          <div className="mt-2 hidden max-h-[62vh] space-y-0.5 overflow-y-auto pr-1 md:block">
            {filteredSections.map((s) => {
              const active = s.id === currentSec.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  title={`${s.headingEn}（PDF p.${s.pdfPageStart}–${s.pdfPageEnd}）`}
                  onClick={() => onSelectSection(unit.key, s.id)}
                  className={`block w-full rounded px-2 py-1.5 text-left text-[11px] leading-snug ${
                    active ? 'bg-brand-600 font-medium text-white' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className={`mr-1 font-semibold ${active ? 'text-white' : 'text-brand-700'}`}>{s.secNum}</span>
                  <span className="line-clamp-2">{s.headingEn.replace(s.secNum, '').trim()}</span>
                </button>
              );
            })}
            {filteredSections.length === 0 && <p className="px-1 py-2 text-[11px] text-slate-400">本章内无匹配小节（也可用页面顶部全库搜索跨章检索）。</p>}
          </div>
        </aside>

        {/* Section full-text reader */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>第 {currentIdx + 1} / {unit.sections.length} 节 · PDF 第 {currentSec.pdfPageStart}–{currentSec.pdfPageEnd} 页</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={currentIdx <= 0}
                onClick={() => onSelectSection(unit.key, unit.sections[currentIdx - 1].id)}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                ← 上一节
              </button>
              <button
                type="button"
                disabled={currentIdx >= unit.sections.length - 1}
                onClick={() => onSelectSection(unit.key, unit.sections[currentIdx + 1].id)}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                下一节 →
              </button>
            </div>
          </div>
          <h3 className="mt-2 text-base font-bold leading-snug text-slate-900">{currentSec.headingEn}</h3>
          <p className="mt-1 text-[11px] text-amber-800">原文性质：FDA 草案指南（非约束性建议，Not for Implementation） · 复制日期 {tree.snapshotDate}</p>

          <div className="mt-4 border-t border-slate-100 pt-4">
            {loading && !detail && <p className="text-xs text-slate-500">正在加载本节英文原文…</p>}
            {detail?.paragraphs?.map((block, i) => {
              const m = block.match(/^\[PDF p\.(\d+)\]\s*([\s\S]*)$/);
              const pg = m ? m[1] : '';
              const body = m ? m[2] : block;
              if (body.startsWith('[Parent section heading]')) {
                return (
                  <p key={i} className="mb-2 rounded bg-slate-50 px-2.5 py-1 text-xs italic text-slate-500">
                    所属上级标题：{body.replace('[Parent section heading]', '').trim()}
                  </p>
                );
              }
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
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <span>以上为 FDA 官方 PDF 英文原文快照，非强制法规正文；理解有疑义请点击右上角“该章官方 PDF ↗”核对原件版式。</span>
            {unit.cfrAnchors[0] && (
              <button
                type="button"
                onClick={() => onOpenRegSection('117', `cfr-117-${unit.cfrAnchors[0]}`)}
                className="font-medium text-brand-700 underline"
              >
                对照 21 CFR §{unit.cfrAnchors[0]} 强制条款 →
              </button>
            )}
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
