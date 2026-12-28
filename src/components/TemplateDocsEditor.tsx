"use client";

import { useEffect, useRef, useState } from "react";
import {
  FRAMEWORK_BADGE_CLASS,
  FRAMEWORK_LABEL,
  getSopMeta,
  groupTemplates,
} from "@/domain/sop/sopCatalog";

export interface TemplateDoc {
  key: string;
  title: string;
  category?: "gmp" | "food_safety" | "recall";
}

export interface GeneratedSop {
  id: string;
  templateKey: string;
  title: string;
  content: string;
}

/**
 * Organized generate/edit UI for a category of SOP/PRP templates:
 * - candidate templates grouped by framework & purpose (SSOP / GMP / HACCP / SC),
 *   collapsed by default except the first group, with search + overlap guidance;
 * - already-generated docs rendered as collapsible cards so long documents do
 *   not stack into one giant page.
 */
export default function TemplateDocsEditor({
  available,
  generated,
  onGenerate,
  onSave,
  onDelete,
  linksByKey,
  singleDownloadHref,
  prpExcludedKeys,
  onTogglePrpInclude,
}: {
  available: TemplateDoc[];
  generated: GeneratedSop[];
  onGenerate: (key: string) => Promise<void>;
  onSave: (sopId: string, content: string, title?: string) => Promise<void>;
  onDelete: (sopId: string) => Promise<void>;
  linksByKey?: Record<string, Array<{ href: string; label: string }>>;
  singleDownloadHref?: (sop: GeneratedSop) => string;
  prpExcludedKeys?: string[];
  onTogglePrpInclude?: (templateKey: string, include: boolean) => Promise<void>;
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [titleDrafts, setTitleDrafts] = useState<Record<string, string>>({});
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [openSops, setOpenSops] = useState<Record<string, boolean>>({});
  const [explicitClosed, setExplicitClosed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [onlyUngenerated, setOnlyUngenerated] = useState(false);
  const [frameworkFilter, setFrameworkFilter] = useState<string>("ALL");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const prevIdsRef = useRef<Set<string>>(new Set(generated.map((g) => g.id)));
  useEffect(() => {
    const prev = prevIdsRef.current;
    const added = generated.filter((g) => !prev.has(g.id)).map((g) => g.id);
    prevIdsRef.current = new Set(generated.map((g) => g.id));
    if (added.length === 1) {
      const id = added[0];
      setOpenSops((s) => ({ ...s, [id]: true }));
    }
  }, [generated]);

  const generatedByKey = new Map<string, GeneratedSop[]>();
  for (const sop of generated) {
    const arr = generatedByKey.get(sop.templateKey) ?? [];
    arr.push(sop);
    generatedByKey.set(sop.templateKey, arr);
  }

  const q = query.trim().toLowerCase();
  const filteredAvailable = available.filter((t) => {
    if (onlyUngenerated && generatedByKey.has(t.key)) return false;
    const meta = getSopMeta(t.key);
    if (frameworkFilter !== "ALL" && (meta?.framework ?? "") !== frameworkFilter) return false;
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      (meta?.summary ?? "").toLowerCase().includes(q) ||
      (meta?.overlapNote ?? "").toLowerCase().includes(q) ||
      t.key.toLowerCase().includes(q)
    );
  });

  const grouped = groupTemplates(filteredAvailable);
  const fullGrouped = groupTemplates(available);
  const defaultOpenGroupKey = fullGrouped[0]?.group.key ?? "";

  const frameworksPresent = Array.from(
    new Set(available.map((t) => getSopMeta(t.key)?.framework).filter(Boolean)),
  ) as Array<keyof typeof FRAMEWORK_LABEL>;

  function isGroupOpen(groupKey: string): boolean {
    if (openGroups[groupKey] !== undefined) return openGroups[groupKey];
    if (q) return true;
    return groupKey === defaultOpenGroupKey;
  }

  function isSopOpen(sop: GeneratedSop): boolean {
    if (openSops[sop.id] !== undefined) return openSops[sop.id];
    if (explicitClosed.has(sop.id)) return false;
    return generated.length <= 2;
  }

  function toggleSop(sop: GeneratedSop) {
    const next = !isSopOpen(sop);
    setOpenSops((s) => ({ ...s, [sop.id]: next }));
    setExplicitClosed((prev) => {
      const nextSet = new Set(prev);
      if (!next) nextSet.add(sop.id); else nextSet.delete(sop.id);
      return nextSet;
    });
  }

  async function runOne(key: string, title: string) {
    setError("");
    setNotice("");
    setBusyKey(key);
    try {
      await onGenerate(key);
      setNotice(`已生成「${title}」并展开在下方，请核对后按需修改。`);
    } catch {
      setError(`生成「${title}」失败，请重试或检查登录状态。`);
    } finally {
      setBusyKey(null);
    }
  }

  async function runBatch(missing: TemplateDoc[], label: string) {
    if (!missing.length || busyKey) return;
    setError("");
    setNotice("");
    let done = 0;
    for (const t of missing) {
      setBusyKey(`batch:${t.key}`);
      try {
        await onGenerate(t.key);
        done += 1;
      } catch {
        setError(`「${t.title}」生成失败，已中止批量生成（已生成 ${done} 份）。`);
        setBusyKey(null);
        return;
      }
    }
    setBusyKey(null);
    setNotice(`「${label}」成套生成完成（本次新生成 ${done} 份，已在下方列出，可逐份展开核对）。`);
  }

  function jumpToSop(sop: GeneratedSop) {
    setOpenSops((s) => ({ ...s, [sop.id]: true }));
    setExplicitClosed((prev) => {
      const next = new Set(prev);
      next.delete(sop.id);
      return next;
    });
    document.getElementById(`sop-card-${sop.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {/* 模板目录（候选生成区） */}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">
              模板目录（按需选用，不必全部生成）
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              已生成 {generated.length} 份 · 本页共 {available.length} 个模板。相近模板已标注用途区别与取舍建议；同一主题选定主文件后不必重复建。
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                const next: Record<string, boolean> = {};
                fullGrouped.forEach((g) => { next[g.group.key] = true; });
                setOpenGroups(next);
              }}
              className="rounded border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-50"
            >
              展开全部分组
            </button>
            <button
              type="button"
              onClick={() => setOpenGroups(Object.fromEntries(fullGrouped.map((g) => [g.group.key, false])))}
              className="rounded border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-50"
            >
              收起全部分组
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索模板名称、用途关键词（如：水质、CoA、培训、内审）…"
            className="min-w-[240px] flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
          />
          <label className="flex items-center gap-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={onlyUngenerated}
              onChange={(e) => setOnlyUngenerated(e.target.checked)}
            />
            只看未生成
          </label>
        </div>

        {frameworksPresent.length > 1 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="mr-1 text-slate-500">按体系筛选：</span>
            {[{ key: "ALL", label: "全部" }, ...frameworksPresent.map((f) => ({ key: f, label: FRAMEWORK_LABEL[f] }))].map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFrameworkFilter(f.key)}
                className={`rounded-full border px-2.5 py-0.5 ${
                  frameworkFilter === f.key
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {grouped.length === 0 && (
            <p className="py-4 text-center text-xs text-slate-500">没有符合当前筛选条件的模板。</p>
          )}
          {grouped.map(({ group, items }) => {
            const open = isGroupOpen(group.key);
            const allInGroup = fullGrouped.find((g) => g.group.key === group.key)?.items ?? items;
            const missing = allInGroup.filter((t) => !generatedByKey.has(t.key));
            const generatedCount = allInGroup.length - missing.length;
            return (
              <div key={group.key} className="overflow-hidden rounded-md border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpenGroups((s) => ({ ...s, [group.key]: !open }))}
                    aria-expanded={open}
                    className="flex flex-1 items-center gap-2 text-left"
                  >
                    <span className="text-xs font-semibold text-slate-400">{open ? "▼" : "▶"}</span>
                    <div>
                      <div className="text-xs font-semibold text-slate-800 sm:text-sm">
                        {group.label}
                        <span className="ml-2 font-normal text-slate-500">
                          （共 {allInGroup.length} · 已生成 {generatedCount} · 未生成 {missing.length}）
                        </span>
                      </div>
                    </div>
                  </button>
                  {group.suiteLabel && missing.length > 0 && (
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => runBatch(missing, group.suiteLabel!)}
                      title={`一次性生成该组尚未生成的 ${missing.length} 份模板`}
                      className="rounded-md border border-brand-300 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50"
                    >
                      {busyKey?.startsWith("batch:") ? `批量生成中（${missing.length} 份待生成）…` : `+ 成套生成剩余 ${missing.length} 份`}
                    </button>
                  )}
                </div>

                {open && (
                  <div className="border-t border-slate-200 bg-white">
                    <p className="border-b border-slate-100 bg-slate-50/50 px-3 py-2 text-xs text-slate-600">
                      {group.description}
                    </p>
                    <div className="divide-y divide-slate-100">
                      {items.map((t) => {
                        const meta = getSopMeta(t.key);
                        const existing = generatedByKey.get(t.key) ?? [];
                        const links = linksByKey?.[t.key] ?? [];
                        return (
                          <div key={t.key} className="flex flex-col justify-between gap-3 px-3 py-3 sm:flex-row sm:items-start">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                {meta && (
                                  <span className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${FRAMEWORK_BADGE_CLASS[meta.framework]}`}>
                                    {FRAMEWORK_LABEL[meta.framework]}
                                  </span>
                                )}
                                <span className="text-xs font-medium text-slate-800 sm:text-sm">{t.title}</span>
                              </div>
                              {meta?.summary && (
                                <p className="mt-1 text-xs leading-relaxed text-slate-600">{meta.summary}</p>
                              )}
                              {meta?.overlapNote && (
                                <p className="mt-1.5 rounded bg-amber-50/80 px-2 py-1 text-[11px] leading-relaxed text-amber-900">
                                  取舍提示：{meta.overlapNote}
                                </p>
                              )}
                              {links.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-3">
                                  {links.map((l) => (
                                    <a key={l.href} href={l.href} className="text-xs font-medium text-brand-700 underline">
                                      {l.label} →
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                            <div className="shrink-0">
                              {existing.length > 0 ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => jumpToSop(existing[0])}
                                    className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                  >
                                    已生成{existing.length > 1 ? ` (${existing.length})` : ""} · 查看
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => runOne(t.key, t.title)}
                                  className="rounded-md border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50"
                                >
                                  {busyKey === t.key || busyKey === `batch:${t.key}` ? "生成中…" : "+ 生成此模板"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 已生成文档 */}
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-800">
            已生成的文档（{generated.length} 份）
          </h3>
          {generated.length > 0 && (
            <div className="flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setExplicitClosed(new Set());
                  setOpenSops(Object.fromEntries(generated.map((g) => [g.id, true])));
                }}
                className="rounded border border-slate-200 px-2 py-1 text-slate-600 hover:bg-white"
              >
                全部展开
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenSops(Object.fromEntries(generated.map((g) => [g.id, false])));
                  setExplicitClosed(new Set(generated.map((g) => g.id)));
                }}
                className="rounded border border-slate-200 px-2 py-1 text-slate-600 hover:bg-white"
              >
                全部收起
              </button>
            </div>
          )}
        </div>

        {generated.length === 0 && (
          <p className="rounded-md border border-dashed border-slate-200 bg-white px-3 py-4 text-xs text-slate-500">
            尚未生成文档。可先在上方分组中生成 1～2 份核对效果，SSOP（8 项）或 SC 管理制度（11 项）可整套生成。
          </p>
        )}

        <div className="space-y-2.5">
          {generated.map((sop) => {
            const open = isSopOpen(sop);
            const draft = drafts[sop.id] ?? sop.content;
            const titleDraft = titleDrafts[sop.id] ?? sop.title;
            const dirty = draft !== sop.content || titleDraft !== sop.title;
            const meta = getSopMeta(sop.templateKey);
            return (
              <div key={sop.id} id={`sop-card-${sop.id}`} className="scroll-mt-4 rounded-lg border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSop(sop)}
                    aria-expanded={open}
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
                  >
                    <span className="text-xs font-semibold text-slate-400">{open ? "▼" : "▶"}</span>
                    <span className="text-sm font-semibold text-slate-800">{sop.title}</span>
                    {meta && (
                      <span className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${FRAMEWORK_BADGE_CLASS[meta.framework]}`}>
                        {FRAMEWORK_LABEL[meta.framework]}
                      </span>
                    )}
                    {meta && <span className="text-xs text-slate-400">{meta.groupDef.label.split("（")[0]}</span>}
                    {dirty && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">未保存修改</span>
                    )}
                    {onTogglePrpInclude && (prpExcludedKeys ?? []).includes(sop.templateKey) && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">未纳入第13章清单</span>
                    )}
                  </button>
                  <div className="flex items-center gap-2">
                    {singleDownloadHref && (
                      <a
                        href={singleDownloadHref(sop)}
                        className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
                      >
                        单份下载 .docx
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleSop(sop)}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      {open ? "收起" : "展开编辑"}
                    </button>
                  </div>
                </div>

                {open && (
                  <div className="border-t border-slate-100 p-4">
                    {onTogglePrpInclude && (
                      <label className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={!(prpExcludedKeys ?? []).includes(sop.templateKey)}
                          onChange={async (e) => {
                            try {
                              await onTogglePrpInclude(sop.templateKey, e.target.checked);
                            } catch {
                              setError("更新第 13 章清单纳入状态失败，请重试。");
                            }
                          }}
                        />
                        纳入独立 HACCP 计划书第 13 章「PRP 与支撑文件清单」（只列名称，正文仍在本模板库单独导出）
                      </label>
                    )}
                    <label className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="shrink-0">文档标题：</span>
                      <input
                        value={titleDraft}
                        onChange={(e) => setTitleDrafts((d) => ({ ...d, [sop.id]: e.target.value }))}
                        className="min-w-[220px] flex-1 rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-800"
                      />
                    </label>
                    <textarea
                      value={draft}
                      onChange={(e) => setDrafts((d) => ({ ...d, [sop.id]: e.target.value }))}
                      rows={16}
                      className="w-full rounded-md border border-slate-200 p-3 font-mono text-xs text-slate-700"
                    />
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyKey !== null || !dirty}
                        onClick={async () => {
                          setBusyKey(`save:${sop.id}`);
                          setError("");
                          try {
                            await onSave(sop.id, draft, titleDraft.trim() || sop.title);
                            setDrafts((d) => { const next = { ...d }; delete next[sop.id]; return next; });
                            setTitleDrafts((d) => { const next = { ...d }; delete next[sop.id]; return next; });
                            setNotice(`「${titleDraft || sop.title}」已保存。`);
                          } catch {
                            setError(`「${sop.title}」保存失败，修改内容仍保留在编辑框中，请重试。`);
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                      >
                        {busyKey === `save:${sop.id}` ? "保存中…" : dirty ? "保存修改" : "已保存"}
                      </button>
                      {dirty && (
                        <button
                          type="button"
                          onClick={() => {
                            setDrafts((d) => { const next = { ...d }; delete next[sop.id]; return next; });
                            setTitleDrafts((d) => { const next = { ...d }; delete next[sop.id]; return next; });
                          }}
                          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                        >
                          放弃未保存更改
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={async () => {
                          if (!window.confirm(`确认删除「${sop.title}」？删除后需重新生成。`)) return;
                          setBusyKey(`del:${sop.id}`);
                          setError("");
                          try {
                            await onDelete(sop.id);
                            setNotice(`已删除「${sop.title}」，如需可重新在上方生成。`);
                          } catch {
                            setError(`删除「${sop.title}」失败，请重试。`);
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="ml-auto rounded-md border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        删除
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
