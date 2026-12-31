'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { PchfBrowseView } from './PchfGuideViews';
import { SeafoodGuideBrowseView } from './SeafoodGuideViews';
import { FsisGuideBrowseView } from './FsisGuideViews';
import { App1HazardMatrixView, FsisProcessHazardView } from './HazardMatrixViews';
import {
  knowledgeCategoryLabels,
  shortScopeLabel,
  type KnowledgeCategory,
  type KnowledgeItem,
  type KnowledgeListItem,
  type KnowledgeRegime,
  type RegulationTreeNode,
  type PchfGuideTreePayload,
  type SeafoodGuideTreePayload,
  type FsisGuideTreePayload,
} from '@/domain/knowledge/knowledgeCatalog';

import type { PracticeChain } from '@/domain/knowledge/knowledgeCatalog';
import { applicabilityConditions, assessKnowledgeApplicability, getPracticeChain, type EvidenceState } from '@/domain/knowledge/knowledgeApplicability';

type RegulationPartMeta = {
  part: string;
  cfrTitle: string;
  titleZh: string;
  authority: string;
  scopeZh: string;
  url: string;
  sha256: string;
  sectionCount: number;
};

type CatalogResponse = {
  items: KnowledgeListItem[];
  total: number;
  offset: number;
  limit: number;
  hasNext: boolean;
  byCategory: Record<KnowledgeCategory, number>;
  retrieval?: { mode: 'hybrid' | 'fallback' | 'not-requested'; semanticOnlyIds: string[] };
  coverageNotice?: string;
  regulationParts: RegulationPartMeta[];
};

type BrowseView =
  | { kind: 'REG'; part: string; sectionId: string | null }
  | { kind: 'STANDARD'; itemId: string; title: string; rulePrefix?: string }
  | { kind: 'LIST'; title: string; note: string; category: KnowledgeCategory; kindParam?: string }
  | { kind: 'MATRIX' }
  | { kind: 'APP1_MATRIX'; groupCode?: string }
  | { kind: 'FSIS_HAZARD'; groupId?: string }
  | { kind: 'PCHF'; unitKey: string; sectionId: string | null }
  | { kind: 'SEAFOOD'; unitKey: string; sectionId: string | null }
  | { kind: 'FSIS'; unitKey: string; sectionId: string | null }
  | { kind: 'CONTROLS' };

const REGIME_OPTIONS: { value: KnowledgeRegime | 'ALL'; label: string }[] = [
  { value: 'ALL', label: '全部法域/体系' },
  { value: 'FDA', label: '美国 FDA' },
  { value: 'FSIS', label: '美国 USDA FSIS' },
  { value: 'CN_GB', label: '中国 GB 标准' },
  { value: 'CODEX_ISO', label: 'Codex / ISO / FSSC' },
  { value: 'INTERNAL', label: '方法与控制工具卡' },
];

const NATURE_SHORT: Record<string, { label: string; cls: string }> = {
  OFFICIAL_ECFR_TEXT: { label: '法规原文', cls: 'bg-sky-100 text-sky-900' },
  CLAUSE_LOCATOR_METHOD: { label: '标准/方法定位', cls: 'bg-emerald-50 text-emerald-900' },
  AUDIT_PROMPT_CARD: { label: '审核提示', cls: 'bg-violet-50 text-violet-900' },
  NON_BINDING_GUIDE: { label: '非约束指南', cls: 'bg-amber-100 text-amber-900' },
  CONTROL_BASIS_CARD: { label: '控制依据卡', cls: 'bg-slate-100 text-slate-700' },
};

const SEARCH_PAGE_SIZE = 12;
const MATRIX_PAGE_SIZE = 20;

export default function KnowledgeCenter({
  initialPart = '',
  initialQuery = '',
}: {
  initialCategory?: string;
  initialPart?: string;
  initialQuery?: string;
}) {
  const validPart = ['117', '120', '123', '416', '417'].includes(initialPart) ? initialPart : '117';
  const [input, setInput] = useState(initialQuery);
  const [q, setQ] = useState(initialQuery.trim());
  const [searchCategory, setSearchCategory] = useState<KnowledgeCategory | 'ALL'>('ALL');
  const [searchRegime, setSearchRegime] = useState<KnowledgeRegime | 'ALL'>('ALL');
  const [searchOffset, setSearchOffset] = useState(0);

  const [view, setView] = useState<BrowseView>(() =>
    !initialQuery.trim() && ['117', '120', '123', '416', '417'].includes(initialPart)
      ? { kind: 'REG', part: initialPart, sectionId: null }
      : { kind: 'REG', part: validPart, sectionId: null },
  );

  const [tree, setTree] = useState<RegulationTreeNode[]>([]);
  const [partsMeta, setPartsMeta] = useState<RegulationPartMeta[]>([]);
  const [pchfTree, setPchfTree] = useState<PchfGuideTreePayload | null>(null);
  const [seafoodTree, setSeafoodTree] = useState<SeafoodGuideTreePayload | null>(null);
  const [fsisTree, setFsisTree] = useState<FsisGuideTreePayload | null>(null);
  const [openParts, setOpenParts] = useState<Record<string, boolean>>({ [validPart]: true });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [needLogin, setNeedLogin] = useState(false);
  const [error, setError] = useState('');

  // Detail cache shared by reader and expanded cards
  const [details, setDetails] = useState<Record<string, KnowledgeItem>>({});
  const detailsRef = useRef<Record<string, KnowledgeItem>>({});
  const inflightDetails = useRef<Set<string>>(new Set());
  const [loadingDetailIds, setLoadingDetailIds] = useState<Record<string, boolean>>({});

  const ensureDetail = useCallback((id: string) => {
    if (!id || detailsRef.current[id] || inflightDetails.current.has(id)) return;
    inflightDetails.current.add(id);
    setLoadingDetailIds((prev) => ({ ...prev, [id]: true }));
    fetch(`/api/knowledge/catalog?detail=${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { detail: KnowledgeItem };
        detailsRef.current[id] = json.detail;
        setDetails((prev) => ({ ...prev, [id]: json.detail }));
      })
      .catch(() => {
        setError('部分原文内容加载失败，请稍后重试。');
      })
      .finally(() => {
        inflightDetails.current.delete(id);
        setLoadingDetailIds((prev) => ({ ...prev, [id]: false }));
      });
  }, []);

  // Load section tree once on mount (auth-gated like other knowledge endpoints).
  useEffect(() => {
    fetch('/api/knowledge/catalog?sectionTree=1', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) {
          setNeedLogin(true);
          return null;
        }
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as { regulationTree: RegulationTreeNode[]; partsMeta: RegulationPartMeta[] };
      })
      .then((json) => {
        if (!json) return;
        setTree(json.regulationTree);
        setPartsMeta(json.partsMeta);
      })
      .catch(() => setError('法规目录加载失败，请刷新重试。'));
  }, []);

  // Debounce search box -> enter search mode; empty input -> stay in current browse view.
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(input.trim());
      setSearchOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [input]);

  // Load FDA PCHF official-snapshot guide tree once on mount.
  useEffect(() => {
    fetch('/api/knowledge/catalog?pchfTree=1', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) return null;
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as PchfGuideTreePayload;
      })
      .then((json) => {
        if (json) setPchfTree(json);
      })
      .catch(() => {});
  }, []);

  // Load FDA Seafood Guide official-snapshot full-text tree once on mount.
  useEffect(() => {
    fetch('/api/knowledge/catalog?seafoodTree=1', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) return null;
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as SeafoodGuideTreePayload;
      })
      .then((json) => {
        if (json) setSeafoodTree(json);
      })
      .catch(() => {});
  }, []);

  // Load USDA FSIS Meat and Poultry Hazards and Controls Guide full-text tree once on mount.
  useEffect(() => {
    fetch('/api/knowledge/catalog?fsisTree=1', { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) return null;
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as FsisGuideTreePayload;
      })
      .then((json) => {
        if (json) setFsisTree(json);
      })
      .catch(() => {});
  }, []);

  // Auto-select first numeric section of a regulation when view has no sectionId yet.
  useEffect(() => {
    if (view.kind !== 'REG' || view.sectionId || tree.length === 0) return;
    const node = tree.find((n) => n.part === view.part);
    const first = node?.groups[0]?.items[0];
    if (first) setView({ kind: 'REG', part: view.part, sectionId: first.id });
  }, [view, tree]);

  // Auto-select first subsection when a PCHF unit view has no sectionId yet.
  useEffect(() => {
    if (view.kind !== 'PCHF' || view.sectionId || !pchfTree) return;
    const unit = pchfTree.units.find((u) => u.key === view.unitKey);
    const first = unit?.sections[0];
    if (first) setView({ kind: 'PCHF', unitKey: view.unitKey, sectionId: first.id });
  }, [view, pchfTree]);

  // Auto-select the unit's single full-text section when a seafood guide unit view has no sectionId yet.
  useEffect(() => {
    if (view.kind !== 'SEAFOOD' || view.sectionId || !seafoodTree) return;
    if (view.unitKey === 'OVERVIEW') return;
    const unit = seafoodTree.units.find((u) => u.unitId === view.unitKey);
    const first = unit?.sections[0] ?? (unit ? { id: unit.itemId } : undefined);
    if (first) setView({ kind: 'SEAFOOD', unitKey: view.unitKey, sectionId: first.id });
  }, [view, seafoodTree]);

  // Auto-select the unit's single full-text section when an FSIS guide unit view has no sectionId yet.
  useEffect(() => {
    if (view.kind !== 'FSIS' || view.sectionId || !fsisTree) return;
    if (view.unitKey === 'OVERVIEW') return;
    const unit = fsisTree.units.find((u) => u.unitId === view.unitKey);
    const first = unit?.sections[0] ?? (unit ? { id: unit.itemId } : undefined);
    if (first) setView({ kind: 'FSIS', unitKey: view.unitKey, sectionId: first.id });
  }, [view, fsisTree]);

  const currentSectionId = view.kind === 'REG' ? view.sectionId : null;
  const currentPchfSectionId = view.kind === 'PCHF' ? view.sectionId : null;
  const currentSeafoodSectionId = view.kind === 'SEAFOOD' ? view.sectionId : null;
  const currentFsisSectionId = view.kind === 'FSIS' ? view.sectionId : null;

  useEffect(() => {
    if (currentPchfSectionId) ensureDetail(currentPchfSectionId);
  }, [currentPchfSectionId, ensureDetail]);
  useEffect(() => {
    if (currentSeafoodSectionId) ensureDetail(currentSeafoodSectionId);
  }, [currentSeafoodSectionId, ensureDetail]);
  useEffect(() => {
    if (currentFsisSectionId) ensureDetail(currentFsisSectionId);
  }, [currentFsisSectionId, ensureDetail]);
  const currentPart = view.kind === 'REG' ? view.part : null;
  const currentPartNode = useMemo(
    () => tree.find((n) => n.part === currentPart) ?? null,
    [tree, currentPart],
  );

  // Preload current reader section detail as soon as selected.
  useEffect(() => {
    if (currentSectionId) ensureDetail(currentSectionId);
  }, [currentSectionId, ensureDetail]);

  // Single-open regulation accordion: keep left tree in sync with the regulation being read.
  const activeRegPart = view.kind === 'REG' ? view.part : null;
  useEffect(() => {
    if (activeRegPart) setOpenParts({ [activeRegPart]: true });
  }, [activeRegPart]);

  // Scroll the active leaf into the sidebar's visible area when reading from search or prev/next.
  useEffect(() => {
    if (!currentSectionId || typeof document === 'undefined') return;
    const btn = document.querySelector(`aside button[data-section-leaf="${currentSectionId}"]`);
    if (btn) btn.scrollIntoView({ block: 'nearest' });
  }, [currentSectionId]);

  // Search mode results
  const [searchRes, setSearchRes] = useState<CatalogResponse | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const isSearchMode = q.trim().length > 0;

  useEffect(() => {
    if (!isSearchMode || needLogin) return;
    let cancelled = false;
    setSearchLoading(true);
    setError('');
    const qs = new URLSearchParams();
    qs.set('q', q);
    qs.set('mode', 'hybrid');
    if (searchCategory !== 'ALL') qs.set('category', searchCategory);
    if (searchRegime !== 'ALL') qs.set('regime', searchRegime);
    qs.set('limit', String(SEARCH_PAGE_SIZE));
    qs.set('offset', String(searchOffset));
    fetch(`/api/knowledge/catalog?${qs.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) {
          if (!cancelled) setNeedLogin(true);
          return null;
        }
        if (!res.ok) throw new Error(String(res.status));
        return (await res.json()) as CatalogResponse;
      })
      .then((json) => {
        if (!json || cancelled) return;
        setSearchRes(json);
        if (json.total > 0 && json.items.length === 0 && searchOffset > 0) setSearchOffset(0);
      })
      .catch(() => {
        if (!cancelled) setError('检索请求失败，请稍后重试。');
      })
      .finally(() => {
        if (!cancelled) setSearchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSearchMode, q, searchCategory, searchRegime, searchOffset, needLogin]);

  function clearSearch() {
    setInput('');
    setQ('');
    setSearchCategory('ALL');
    setSearchRegime('ALL');
    setSearchOffset(0);
  }

  function goBrowse(next: BrowseView, partToOpen?: string) {
    clearSearch();
    setView(next);
    if (partToOpen) {
      setOpenParts({ [partToOpen]: true });
    }
    setMobileNavOpen(false);
  }

  function openRegSection(part: string, sectionId: string) {
    goBrowse({ kind: 'REG', part, sectionId }, part);
  }

  function stepSection(delta: number) {
    if (view.kind !== 'REG' || !currentPartNode || !view.sectionId) return;
    const all = currentPartNode.groups.flatMap((g) => g.items);
    const idx = all.findIndex((s) => s.id === view.sectionId);
    const next = all[idx + delta];
    if (next) {
      setView({ kind: 'REG', part: view.part, sectionId: next.id });
      setMobileNavOpen(false);
    }
  }

  const isNavActive = (v: BrowseView): boolean => {
    if (isSearchMode) return false;
    if (v.kind === 'REG' && view.kind === 'REG') return v.part === view.part;
    if (v.kind === 'STANDARD' && view.kind === 'STANDARD') return v.itemId === view.itemId;
    if (v.kind === 'LIST' && view.kind === 'LIST') return v.title === view.title;
    if (v.kind === 'PCHF' && view.kind === 'PCHF') return v.unitKey === view.unitKey;
    if (v.kind === 'SEAFOOD' && view.kind === 'SEAFOOD') return v.unitKey === view.unitKey;
    if (v.kind === 'FSIS' && view.kind === 'FSIS') return v.unitKey === view.unitKey;
    return v.kind === view.kind && v.kind !== 'REG' && v.kind !== 'LIST' && v.kind !== 'PCHF' && v.kind !== 'SEAFOOD' && v.kind !== 'FSIS';
  };

  return (
    <div>
      {needLogin && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <span>检索法规全文与知识目录需登录后使用；登录完成后会自动回到本页。</span>
          <Link href="/login?callbackUrl=/knowledge" className="rounded-lg bg-brand-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">
            登录后使用知识库
          </Link>
        </div>
      )}

      {error && (
        <div role="alert" className="mb-3 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-medium underline">知道了</button>
        </div>
      )}

      {/* Mobile search box always visible on first screen + directory toggle */}
      <div className="mb-3 space-y-2 lg:hidden">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="relative">
            <input
              type="search"
              aria-label="全库搜索"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入条款号（如 117.130）或完整问题…"
              maxLength={160}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-3 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none"
            />
            {input && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={clearSearch}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-sm text-slate-400 hover:text-slate-700"
              >
                ×
              </button>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen((v) => !v)}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-sm font-medium text-slate-800"
        >
          {mobileNavOpen ? '收起目录导航 ▲' : '展开目录导航（法规树 / 标准 / 指南 / PRP）▼'}
        </button>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* LEFT SIDEBAR */}
        <aside className={`${mobileNavOpen ? 'block' : 'hidden'} rounded-xl border border-slate-200 bg-white lg:block lg:sticky lg:top-4`}>
          <div className="hidden border-b border-slate-100 p-3 lg:block">
            <div className="relative">
              <input
                type="search"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="输入关键词实时检索全库…"
                maxLength={160}
                className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-3 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none"
              />
              {input && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={clearSearch}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-sm text-slate-400 hover:text-slate-700"
                >
                  ×
                </button>
              )}
            </div>
            <p className="mt-1.5 px-0.5 text-[11px] leading-relaxed text-slate-500">
              输入即搜（支持条款号如 <code className="text-slate-600">117.130</code>、中英文关键词）。清空搜索即回到左侧目录阅读。
            </p>
          </div>

          <nav className="max-h-[70vh] overflow-y-auto p-2.5" aria-label="知识库目录">
            {/* 1. Regulations */}
            <div className="mb-2">
              <div className="flex items-center justify-between px-2 py-1.5 text-xs font-semibold text-slate-900">
                <span>法规原文（eCFR 全文）</span>
                <span className="font-normal text-slate-500">110 节</span>
              </div>
              <div className="mt-1 space-y-1">
                {tree.length === 0 && !needLogin && <p className="px-2 py-2 text-xs text-slate-400">正在加载法规目录…</p>}
                {tree.map((node) => {
                  const open = Boolean(openParts[node.part]);
                  const partActive = !isSearchMode && view.kind === 'REG' && view.part === node.part;
                  return (
                    <div key={node.part}>
                      <button
                        type="button"
                        onClick={() => {
                          if (open) {
                            setOpenParts({});
                          } else {
                            setOpenParts({ [node.part]: true });
                            if (!(view.kind === 'REG' && view.part === node.part)) {
                              clearSearch();
                              setView({ kind: 'REG', part: node.part, sectionId: null });
                            }
                          }
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs ${
                          partActive ? 'bg-brand-50 font-semibold text-brand-900' : 'text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <span className="w-3 text-slate-400">{open ? '▾' : '▸'}</span>
                          <span className="truncate">
                            {node.part === '416' || node.part === '417' ? `9 CFR Part ${node.part}` : `21 CFR Part ${node.part}`}
                          </span>
                        </span>
                        <span className="ml-1 shrink-0 text-[11px] font-normal text-slate-500">{node.totalCount}</span>
                      </button>
                      {open && (
                        <div className="mb-1 ml-3 border-l border-slate-200 pl-1.5">
                          <p className="px-1.5 py-1 text-[11px] text-slate-500">{node.shortLabel}</p>
                          {node.groups.map((g) => (
                            <div key={g.groupLabel} className="mb-1">
                              <p className="px-1.5 py-1 text-[10px] font-medium leading-snug text-slate-400">{g.groupLabel}</p>
                              {g.items.map((leaf) => {
                                const active = !isSearchMode && view.kind === 'REG' && view.sectionId === leaf.id;
                                return (
                                  <button
                                    key={leaf.id}
                                    type="button"
                                    data-section-leaf={leaf.id}
                                    title={`${leaf.citation} ${leaf.headingZh}（${leaf.headingEn}）`}
                                    onClick={() => openRegSection(node.part, leaf.id)}
                                    className={`block w-full truncate rounded px-1.5 py-1 text-left text-xs leading-snug ${
                                      active ? 'bg-brand-600 font-medium text-white' : 'text-slate-700 hover:bg-slate-100'
                                    }`}
                                  >
                                    {leaf.citation} {leaf.headingZh}
                                  </button>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PCHF official snapshot full text */}
            <NavGroup title="FDA PCHF 指南全文（官方快照）">
              <div className="mb-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
                15 个官方单元 · {pchfTree ? pchfTree.totalSections : '…'} 小节。全部为 FDA 草案指南（非约束性建议），复制日期 2026-12-30。
              </div>
              <NavItem
                label="PCHF 全文总览与使用边界"
                active={!isSearchMode && isNavActive({ kind: 'PCHF', unitKey: 'OVERVIEW', sectionId: null })}
                onClick={() => goBrowse({ kind: 'PCHF', unitKey: 'OVERVIEW', sectionId: null })}
              />
              {(pchfTree?.units ?? []).map((u) => (
                <button
                  key={u.key}
                  type="button"
                  onClick={() => goBrowse({ kind: 'PCHF', unitKey: u.key, sectionId: null })}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                    !isSearchMode && view.kind === 'PCHF' && view.unitKey === u.key
                      ? 'bg-brand-50 font-semibold text-brand-900'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{u.shortLabelZh}</span>
                  <span className="shrink-0 text-[10px] font-normal text-slate-400">{u.sectionCount}</span>
                </button>
              ))}
              <NavItem
                label="未发布章节说明（6 章 Coming Soon）"
                active={!isSearchMode && isNavActive({ kind: 'PCHF', unitKey: '__COMING_SOON__', sectionId: null })}
                onClick={() => goBrowse({ kind: 'PCHF', unitKey: '__COMING_SOON__', sectionId: null })}
              />
            </NavGroup>

            {/* FDA Seafood Guide official snapshot full text */}
            <NavGroup title="FDA 水产品指南全文（2022-06）">
              <div className="mb-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
                {seafoodTree ? seafoodTree.units.length : 36} 个单元 · {seafoodTree ? seafoodTree.totalPdfPages : 553} 页 · {seafoodTree ? seafoodTree.totalParagraphs : 528} 段。非约束性指南，非 21 CFR 123 法规正文。
              </div>
              <NavItem
                label="水产品指南全文总览与使用边界"
                active={!isSearchMode && isNavActive({ kind: 'SEAFOOD', unitKey: 'OVERVIEW', sectionId: null })}
                onClick={() => goBrowse({ kind: 'SEAFOOD', unitKey: 'OVERVIEW', sectionId: null })}
              />
              {(seafoodTree?.units ?? []).map((u) => (
                <button
                  key={u.unitId}
                  type="button"
                  onClick={() => goBrowse({ kind: 'SEAFOOD', unitKey: u.unitId, sectionId: null })}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                    !isSearchMode && view.kind === 'SEAFOOD' && view.unitKey === u.unitId
                      ? 'bg-brand-50 font-semibold text-brand-900'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{u.shortLabelZh}</span>
                  <span className="shrink-0 text-[10px] font-normal text-slate-400">{u.paragraphCount}</span>
                </button>
              ))}
            </NavGroup>

            {/* USDA FSIS guide official snapshot full text */}
            <NavGroup title="FSIS 肉禽指南全文（2018-03）">
              <div className="mb-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
                {fsisTree ? fsisTree.units.length : 8} 个单元 · {fsisTree ? fsisTree.totalPdfPages : 66} 页 · {fsisTree ? fsisTree.totalParagraphs : 66} 段。非约束性指南，非 9 CFR 416/417 法规正文。
              </div>
              <NavItem
                label="FSIS 指南全文总览与使用边界"
                active={!isSearchMode && isNavActive({ kind: 'FSIS', unitKey: 'OVERVIEW', sectionId: null })}
                onClick={() => goBrowse({ kind: 'FSIS', unitKey: 'OVERVIEW', sectionId: null })}
              />
              {(fsisTree?.units ?? []).map((u) => (
                <button
                  key={u.unitId}
                  type="button"
                  onClick={() => goBrowse({ kind: 'FSIS', unitKey: u.unitId, sectionId: null })}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs ${
                    !isSearchMode && view.kind === 'FSIS' && view.unitKey === u.unitId
                      ? 'bg-brand-50 font-semibold text-brand-900'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate">{u.shortLabelZh}</span>
                  <span className="shrink-0 text-[10px] font-normal text-slate-400">{u.paragraphCount}</span>
                </button>
              ))}
            </NavGroup>

            {/* 2. GB Standards */}
            <NavGroup title="中国国家标准（GB）">
              <NavItem label="GB 14881-2025 卫生规范" active={!isSearchMode && isNavActive({ kind: 'STANDARD', itemId: 'std-gb-14881-overview', title: '' })} onClick={() => goBrowse({ kind: 'STANDARD', itemId: 'std-gb-14881-overview', title: 'GB 14881-2025 食品生产通用卫生规范', rulePrefix: 'GB 14881' })} />
              <NavItem label="GB 2760-2024 食品添加剂" active={!isSearchMode && isNavActive({ kind: 'STANDARD', itemId: 'std-gb-2760-2024', title: '' })} onClick={() => goBrowse({ kind: 'STANDARD', itemId: 'std-gb-2760-2024', title: 'GB 2760-2024 食品添加剂使用标准' })} />
              <NavItem label="GB 7718-2025 致敏标示" active={!isSearchMode && isNavActive({ kind: 'STANDARD', itemId: 'std-gb-7718-2025', title: '' })} onClick={() => goBrowse({ kind: 'STANDARD', itemId: 'std-gb-7718-2025', title: 'GB 7718-2025 标签与致敏物质' })} />
              <NavItem label="GB 5749-2022 饮用水" active={!isSearchMode && isNavActive({ kind: 'STANDARD', itemId: 'std-gb-5749-2022', title: '' })} onClick={() => goBrowse({ kind: 'STANDARD', itemId: 'std-gb-5749-2022', title: 'GB 5749-2022 生活饮用水' })} />
            </NavGroup>

            {/* 3. International */}
            <NavGroup title="国际方法（Codex / ISO / FSSC）">
              <NavItem label="CXC 1-1969 (2022) 卫生总则" active={!isSearchMode && isNavActive({ kind: 'STANDARD', itemId: 'std-cxc-1-overview', title: '' })} onClick={() => goBrowse({ kind: 'STANDARD', itemId: 'std-cxc-1-overview', title: 'CXC 1-1969 (2022) Codex 卫生总则', rulePrefix: 'CXC 1-1969' })} />
              <NavItem label="ISO 22000 / FSSC V7 版本导航" active={!isSearchMode && isNavActive({ kind: 'STANDARD', itemId: 'std-iso-22000-fssc-roadmap', title: '' })} onClick={() => goBrowse({ kind: 'STANDARD', itemId: 'std-iso-22000-fssc-roadmap', title: 'ISO 22000 / FSSC 22000 版本导航' })} />
            </NavGroup>

            {/* 4. PRP */}
            <NavGroup title="前提方案审核要点">
              <NavItem label="ISO 22002-1:2025（食品生产 PRP）" active={!isSearchMode && isNavActive({ kind: 'LIST', title: 'ISO 22002-1:2025 前提方案审核要点', note: '', category: 'PRP_REVIEW' })} onClick={() => goBrowse({ kind: 'LIST', title: 'ISO 22002-1:2025 前提方案审核要点', note: '内部审核提示卡（非标准原文翻译），按条款号排列。', category: 'PRP_REVIEW', kindParam: 'PRP_PROMPT' })} />
              <NavItem label="ISO 22002-100:2025（通用前提方案）" active={!isSearchMode && isNavActive({ kind: 'LIST', title: 'ISO 22002-100:2025 通用前提方案要点', note: '', category: 'PRP_REVIEW' })} onClick={() => goBrowse({ kind: 'LIST', title: 'ISO 22002-100:2025 通用前提方案要点', note: '内部审核提示卡（非标准原文翻译），按条款号排列。', category: 'PRP_REVIEW', kindParam: 'PRP_PROMPT' })} />
            </NavGroup>

            {/* 5. Guides */}
            <NavGroup title="指南危害参考（非约束）">
              <NavItem
                label="食品组危害矩阵（16 大组，原料亚类→生物/化学危害标记+脚注）"
                active={!isSearchMode && isNavActive({ kind: 'APP1_MATRIX' })}
                onClick={() => goBrowse({ kind: 'APP1_MATRIX' })}
              />
              <NavItem
                label="工艺与设施危害参考（FSIS 145 行 + PCHF 专题直达）"
                active={!isSearchMode && isNavActive({ kind: 'FSIS_HAZARD' })}
                onClick={() => goBrowse({ kind: 'FSIS_HAZARD' })}
              />
              <NavItem
                label="水产品物种矩阵（1028 行）"
                active={!isSearchMode && isNavActive({ kind: 'MATRIX' })}
                onClick={() => goBrowse({ kind: 'MATRIX' })}
              />
              <NavItem
                label="附录 1 官方表格全文（A1.10 / A1.11）"
                active={!isSearchMode && view.kind === 'PCHF' && view.unitKey === 'app1' && (view.sectionId === 'pchf-app1-35-a1.10' || view.sectionId === 'pchf-app1-36-a1.11')}
                onClick={() => goBrowse({ kind: 'PCHF', unitKey: 'app1', sectionId: 'pchf-app1-35-a1.10' })}
              />
              <NavItem label="指南出处与章节导航（4 份指南）" active={!isSearchMode && isNavActive({ kind: 'LIST', title: '指南出处与章节导航', note: '', category: 'GUIDE_HAZARD' })} onClick={() => goBrowse({ kind: 'LIST', title: '指南出处与章节导航', note: '各参考指南的来源性质、章节页码定位与官方链接（均非法规正文）。', category: 'GUIDE_HAZARD', kindParam: 'GUIDE_OVERVIEW' })} />
              <NavItem
                label="特定规则候选条目（27 条）"
                active={!isSearchMode && isNavActive({ kind: 'LIST', title: '特定规则候选条目（27 条）', note: '', category: 'GUIDE_HAZARD' })}
                onClick={() => goBrowse({ kind: 'LIST', title: '特定规则候选条目（27 条）', note: '仅服务特定候选核查规则的 27 条最小提示集（来自锁定 hazardKnowledge.catalog()），不代表全部危害参考；非约束性，引用出处见各条目定位。', category: 'GUIDE_HAZARD', kindParam: 'GUIDE_HAZARD_REF' })}
              />
            </NavGroup>

            {/* 6. Controls */}
            <NavGroup title="控制措施方法">
              <NavItem label="控制措施与依据卡（28 项）" active={!isSearchMode && isNavActive({ kind: 'CONTROLS' })} onClick={() => goBrowse({ kind: 'CONTROLS' })} />
            </NavGroup>
          </nav>
        </aside>

        {/* RIGHT MAIN AREA */}
        <div className="min-w-0">
          {needLogin ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              登录后即可浏览完整目录树、阅读法规原文和检索全部资料。
            </div>
          ) : isSearchMode ? (
            <SearchResultsPane
              q={q}
              res={searchRes}
              loading={searchLoading}
              category={searchCategory}
              regime={searchRegime}
              details={details}
              loadingDetailIds={loadingDetailIds}
              onCategory={(c) => {
                setSearchCategory(c);
                setSearchOffset(0);
              }}
              onRegime={(r) => {
                setSearchRegime(r);
                setSearchOffset(0);
              }}
              onPage={(nextOffset) => setSearchOffset(nextOffset)}
              onEnsureDetail={ensureDetail}
              onOpenInReader={(item) => {
                const k = item.meta?.kind;
                if (k === 'FDA_PCHF_SECTION') {
                  goBrowse({ kind: 'PCHF', unitKey: String(item.meta?.unitKey ?? 'ch1'), sectionId: item.id });
                } else if (k === 'FDA_SEAFOOD_GUIDE_SECTION') {
                  goBrowse({ kind: 'SEAFOOD', unitKey: String(item.meta?.unitKey ?? item.meta?.unitId ?? 'intro'), sectionId: item.id });
                } else if (k === 'FSIS_GUIDE_SECTION') {
                  goBrowse({ kind: 'FSIS', unitKey: String(item.meta?.unitKey ?? item.meta?.unitId ?? 'front'), sectionId: item.id });
                } else if (k === 'APP1_MATRIX_ROW' || k === 'APP1_FOOD_GROUP') {
                  goBrowse({ kind: 'APP1_MATRIX', groupCode: String(item.meta?.groupCode ?? '1A') });
                } else if (k === 'FSIS_HAZARD_ROW' || k === 'FSIS_STEP') {
                  goBrowse({ kind: 'FSIS_HAZARD', groupId: String(item.meta?.groupId ?? 'FS-34') });
                } else if (item.part) {
                  openRegSection(item.part, item.id);
                }
              }}
            />
          ) : view.kind === 'REG' ? (
            <RegulationReader
              view={view}
              partMeta={partsMeta.find((p) => p.part === view.part)}
              treeNode={currentPartNode}
              detail={view.sectionId ? details[view.sectionId] : undefined}
              loading={view.sectionId ? Boolean(loadingDetailIds[view.sectionId]) : false}
              onStep={stepSection}
            />
          ) : view.kind === 'STANDARD' ? (
            <StandardBrowseView view={view} detail={details[view.itemId]} loading={Boolean(loadingDetailIds[view.itemId])} onEnsureDetail={ensureDetail} />
          ) : view.kind === 'LIST' ? (
            <ListBrowseView view={view} />
          ) : view.kind === 'MATRIX' ? (
            <MatrixTableView />
          ) : view.kind === 'APP1_MATRIX' ? (
            <App1HazardMatrixView
              key={view.groupCode ?? 'app1-default'}
              initialGroupCode={view.groupCode}
              onOpenPchfTopic={(unitKey, sectionId) => goBrowse({ kind: 'PCHF', unitKey, sectionId })}
            />
          ) : view.kind === 'FSIS_HAZARD' ? (
            <FsisProcessHazardView
              key={view.groupId ?? 'fsis-default'}
              initialGroupId={view.groupId}
              onOpenPchfTopic={(unitKey, sectionId) => goBrowse({ kind: 'PCHF', unitKey, sectionId })}
            />
          ) : view.kind === 'PCHF' ? (
            <PchfBrowseView
              view={view}
              tree={pchfTree}
              detail={view.sectionId ? details[view.sectionId] : undefined}
              loading={view.sectionId ? Boolean(loadingDetailIds[view.sectionId]) : false}
              onOpenUnit={(unitKey, sectionId = null) => goBrowse({ kind: 'PCHF', unitKey, sectionId })}
              onSelectSection={(unitKey, sectionId) => setView({ kind: 'PCHF', unitKey, sectionId })}
              onOpenRegSection={(part, id) => openRegSection(part, id)}
            />
          ) : view.kind === 'SEAFOOD' ? (
            <SeafoodGuideBrowseView
              view={view}
              tree={seafoodTree}
              detail={view.sectionId ? details[view.sectionId] : undefined}
              loading={view.sectionId ? Boolean(loadingDetailIds[view.sectionId]) : false}
              onOpenUnit={(unitKey, sectionId = null) => goBrowse({ kind: 'SEAFOOD', unitKey, sectionId })}
              onOpenRegSection={(part, id) => openRegSection(part, id)}
            />
          ) : view.kind === 'FSIS' ? (
            <FsisGuideBrowseView
              view={view}
              tree={fsisTree}
              detail={view.sectionId ? details[view.sectionId] : undefined}
              loading={view.sectionId ? Boolean(loadingDetailIds[view.sectionId]) : false}
              onOpenUnit={(unitKey, sectionId = null) => goBrowse({ kind: 'FSIS', unitKey, sectionId })}
              onOpenRegSection={(part, id) => openRegSection(part, id)}
              onOpenMatrix={() => goBrowse({ kind: 'FSIS_HAZARD' })}
            />
          ) : (
            <ControlsGridView />
          )}
        </div>
      </div>
    </div>
  );
}

function NavGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-2 border-t border-slate-100 pt-2">
      <p className="px-2 py-1 text-xs font-semibold text-slate-900">{title}</p>
      <div className="mt-0.5 space-y-0.5">{children}</div>
    </div>
  );
}

function NavItem({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full rounded-md px-2.5 py-1.5 text-left text-xs leading-snug transition-colors ${
        active ? 'bg-brand-50 font-semibold text-brand-900' : 'text-slate-700 hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  );
}

/* ---------------- Regulation Reader ---------------- */

function RegulationReader({
  view,
  partMeta,
  treeNode,
  detail,
  loading,
  onStep,
}: {
  view: Extract<BrowseView, { kind: 'REG' }>;
  partMeta?: RegulationPartMeta;
  treeNode: RegulationTreeNode | null;
  detail?: KnowledgeItem;
  loading: boolean;
  onStep: (delta: number) => void;
}) {
  const [copied, setCopied] = useState(false);
  const flatLeaves = useMemo(() => treeNode?.groups.flatMap((g) => g.items) ?? [], [treeNode]);
  const idx = detail ? flatLeaves.findIndex((l) => l.id === detail.id) : -1;

  async function copyCitation() {
    if (!detail) return;
    const text = `${partMeta?.cfrTitle ?? ''} ${detail.citation} ${detail.title.replace(/^§\d+\.\d+\s*/, '')}\n中文要点（辅助摘译）：${detail.summary}\n官方来源：${detail.sourceUrl ?? ''}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Part header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-sky-700">法规原文 · {partMeta?.authority}</p>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">{partMeta?.cfrTitle} · {partMeta?.titleZh}</h2>
          </div>
          {partMeta?.url && (
            <a href={partMeta.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-700 underline">
              官方 eCFR 现行文本 ↗
            </a>
          )}
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-600"><strong>适用范围：</strong>{partMeta?.scopeZh}</p>
      </div>

      {/* Section content */}
      {!detail && loading && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">正在加载条文原文…</div>
      )}
      {!detail && !loading && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          请从左侧目录选择一个条款阅读（例如 §117.130 危害分析）。
        </div>
      )}
      {detail && (
        <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-slate-900">{detail.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{detail.subtitle}（英文标题）</p>
            </div>
            <button
              type="button"
              onClick={copyCitation}
              className="shrink-0 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {copied ? '已复制引用 ✓' : '复制条文引用'}
            </button>
          </div>

          <div className="mt-4 rounded-lg bg-amber-50/70 p-3.5 text-sm leading-relaxed text-slate-800">
            <p className="mb-1 text-xs font-semibold text-amber-900">中文要点（辅助摘译，法律解释以英文原文为准）</p>
            <p>{detail.summary}</p>
          </div>

          <div className="mt-5">
            <h4 className="text-xs font-semibold text-slate-700">
              官方英文条文原文（共 {detail.paragraphsCount ?? detail.paragraphs?.length ?? 0} 段）
            </h4>
            <div className="mt-2 space-y-2.5 border-l-2 border-brand-200 pl-4 text-[13px] leading-relaxed text-slate-800">
              {(detail.paragraphs ?? []).map((p, i) => (
                <p key={i} className="break-words">{p}</p>
              ))}
            </div>
          </div>

          {/* Related rules */}
          {Array.isArray(detail.meta?.relatedRules) && (detail.meta.relatedRules as unknown[]).length > 0 && (
            <details className="mt-5 rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs">
              <summary className="cursor-pointer font-medium text-slate-800">
                关联候选核查规则提示（{(detail.meta.relatedRules as unknown[]).length} 项 · 仅供参考，须现场证据核实，不自动判定合规）
              </summary>
              <div className="mt-2.5 space-y-2">
                {(detail.meta.relatedRules as { id: string; clause: string; title: string; need: string[]; hit?: string; exception?: string }[]).map((r) => (
                  <RuleBlock key={r.id} r={r} />
                ))}
              </div>
            </details>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <span>快照：{detail.snapshotDates?.join(' / ')} · SHA-256：{detail.sha256?.slice(0, 16)}…</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={idx <= 0}
                onClick={() => onStep(-1)}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 enabled:hover:bg-slate-50 disabled:opacity-40"
              >
                ← 上一节
              </button>
              <button
                type="button"
                disabled={idx < 0 || idx >= flatLeaves.length - 1}
                onClick={() => onStep(1)}
                className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 enabled:hover:bg-slate-50 disabled:opacity-40"
              >
                下一节 →
              </button>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}

function RuleBlock({ r }: { r: { id: string; clause: string; title: string; need: string[]; hit?: string; exception?: string } }) {
  return (
    <div className="rounded-md bg-white p-3">
      <p className="font-semibold text-slate-900">{r.id} · {r.clause} {r.title}</p>
      <p className="mt-1 text-slate-700"><span className="font-medium">需核对：</span>{(r.need || []).join('、')}</p>
      {r.hit && <p className="mt-0.5 text-slate-600"><span className="font-medium">典型缺口：</span>{r.hit}</p>}
      {r.exception && <p className="mt-0.5 text-slate-500"><span className="font-medium">例外/替代：</span>{r.exception}</p>}
    </div>
  );
}

/* ---------------- Search Results ---------------- */

function SearchResultsPane({
  q,
  res,
  loading,
  category,
  regime,
  details,
  loadingDetailIds,
  onCategory,
  onRegime,
  onPage,
  onEnsureDetail,
  onOpenInReader,
}: {
  q: string;
  res: CatalogResponse | null;
  loading: boolean;
  category: KnowledgeCategory | 'ALL';
  regime: KnowledgeRegime | 'ALL';
  details: Record<string, KnowledgeItem>;
  loadingDetailIds: Record<string, boolean>;
  onCategory: (c: KnowledgeCategory | 'ALL') => void;
  onRegime: (r: KnowledgeRegime | 'ALL') => void;
  onPage: (offset: number) => void;
  onEnsureDetail: (id: string) => void;
  onOpenInReader: (item: KnowledgeListItem) => void;
}) {
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const catOrder: (KnowledgeCategory | 'ALL')[] = [
    'ALL',
    'REGULATION_TEXT',
    'STANDARD_METHOD',
    'PRP_REVIEW',
    'GUIDE_HAZARD',
    'CONTROL_BASIS',
  ];
  const sumCount = res ? Object.values(res.byCategory).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            “{q}” 检索结果 <span className="ml-1 font-normal text-slate-500">（共 {res ? res.total : '…'} 条）</span>
          </h2>
          <select
            value={regime}
            onChange={(e) => onRegime(e.target.value as KnowledgeRegime | 'ALL')}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-700"
          >
            {REGIME_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {catOrder.map((c) => {
            const count = res ? (c === 'ALL' ? sumCount : res.byCategory[c]) : 0;
            return (
              <button
                key={c}
                type="button"
                onClick={() => onCategory(c)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                  category === c ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {c === 'ALL' ? '全部类别' : knowledgeCategoryLabels[c]}（{count}）
              </button>
            );
          })}
        </div>
      </div>

      {loading && <p className="px-1 text-xs text-slate-500">正在检索…</p>}
      {!loading && res?.retrieval?.mode === 'fallback' && (
        <p role="status" className="px-1 text-xs text-slate-600">本地语义检索暂不可用，当前仅显示关键词结果。</p>
      )}
      {!loading && res?.coverageNotice && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">{res.coverageNotice}</p>
      )}
      {!loading && res && res.items.length === 0 && !res.coverageNotice && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          未找到匹配条目。试试减少关键词、去掉法规部限制或切换“全部法域”。
        </div>
      )}

      {res?.items.map((item) => {
        const open = Boolean(openIds[item.id]);
        const detail = details[item.id];
        const isMatrixKind = ['APP1_MATRIX_ROW', 'APP1_FOOD_GROUP', 'FSIS_HAZARD_ROW', 'FSIS_STEP'].includes(String(item.meta?.kind ?? ''));
        const isGuideReaderKind = item.meta?.kind === 'FDA_PCHF_SECTION' || item.meta?.kind === 'FDA_SEAFOOD_GUIDE_SECTION' || item.meta?.kind === 'FSIS_GUIDE_SECTION';
        const ns = NATURE_SHORT[item.contentNature] ?? { label: item.natureLabel, cls: 'bg-slate-100 text-slate-700' };
        return (
          <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className={`rounded px-2 py-0.5 font-medium ${ns.cls}`}>{ns.label}</span>
              {res.retrieval?.semanticOnlyIds.includes(item.id) && (
                <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">语义相关参考 · 适用性待核</span>
              )}
              <span className="text-slate-500">{shortScopeLabel(item)}</span>
            </div>
            <h3 className="mt-1.5 text-sm font-semibold text-slate-900 sm:text-base">{item.title}</h3>
            {item.contentNature !== 'OFFICIAL_ECFR_TEXT' && item.subtitle && item.subtitle !== item.title && (
              <p className="mt-0.5 text-xs text-slate-500">{item.subtitle}</p>
            )}
            <p className={`mt-2 text-xs leading-relaxed text-slate-700 ${open ? '' : 'line-clamp-2'}`}>{item.summary}</p>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                {item.locator && <span>{item.locator}</span>}
                {item.sourceUrl && (
                  <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                    官方出处 ↗
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2">
                {((item.hasFullText && item.part) || isGuideReaderKind || isMatrixKind) && (
                  <button
                    type="button"
                    onClick={() => onOpenInReader(item)}
                    className="rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100"
                  >
                    {isMatrixKind ? '在矩阵视图中打开 →' : '在阅读视图中打开 →'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const next = !open;
                    setOpenIds((prev) => ({ ...prev, [item.id]: next }));
                    if (next) onEnsureDetail(item.id);
                  }}
                  className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {item.hasFullText ? (open ? '收起英文原文' : '展开英文原文') : (open ? '收起明细' : '查看明细')}
                </button>
              </div>
            </div>

            {open && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                {item.hasFullText && (
                  <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-800">
                    {isGuideReaderKind && <ReadableMeta meta={item.meta} />}
                    {loadingDetailIds[item.id] && !detail && <p className="text-slate-500">正在加载英文原文…</p>}
                    {(detail?.paragraphs ?? []).map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                    <p className="pt-1 text-[11px] text-slate-500">
                      <span className="font-medium">适用范围提示：</span>{item.scopeNote}
                    </p>
                  </div>
                )}
                {!item.hasFullText && (
                  <div className="text-xs">
                    <p className="mb-2 rounded bg-amber-50/70 p-2 leading-relaxed text-amber-950">
                      <span className="font-medium">适用边界：</span>{item.scopeNote}
                    </p>
                    {getPracticeChain(item) && <ApplicabilityCheck key={`${q}:${regime}:${item.id}`} item={item} />}
                    <ReadableMeta meta={item.meta} />
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}

      {res && res.total > SEARCH_PAGE_SIZE && (
        <div className="flex items-center justify-center gap-3 py-2 text-xs text-slate-600">
          <button
            type="button"
            disabled={res.offset === 0 || loading}
            onClick={() => onPage(Math.max(0, res.offset - SEARCH_PAGE_SIZE))}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium disabled:opacity-40"
          >
            上一页
          </button>
          <span>第 {Math.floor(res.offset / SEARCH_PAGE_SIZE) + 1} / {Math.ceil(res.total / SEARCH_PAGE_SIZE)} 页</span>
          <button
            type="button"
            disabled={!res.hasNext || loading}
            onClick={() => onPage(res.offset + SEARCH_PAGE_SIZE)}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 font-medium disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------- Standard Browse ---------------- */

function StandardBrowseView({
  view,
  detail,
  loading,
  onEnsureDetail,
}: {
  view: Extract<BrowseView, { kind: 'STANDARD' }>;
  detail?: KnowledgeItem;
  loading: boolean;
  onEnsureDetail: (id: string) => void;
}) {
  const [rules, setRules] = useState<KnowledgeListItem[]>([]);
  const [openRuleIds, setOpenRuleIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    onEnsureDetail(view.itemId);
    if (!view.rulePrefix) {
      setRules([]);
      return;
    }
    let cancelled = false;
    fetch('/api/knowledge/catalog?category=STANDARD_METHOD&limit=50', { cache: 'no-store' })
      .then((r) => r.json() as Promise<CatalogResponse>)
      .then((j) => {
        if (!cancelled) setRules(j.items.filter((i) => i.citation.startsWith(view.rulePrefix!)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [view.itemId, view.rulePrefix, onEnsureDetail]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        {loading && !detail && <p className="text-xs text-slate-500">正在加载标准概览…</p>}
        {detail && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className={`rounded px-2 py-0.5 font-medium ${NATURE_SHORT[detail.contentNature]?.cls ?? ''}`}>
                {NATURE_SHORT[detail.contentNature]?.label ?? '方法定位'}
              </span>
              <span className="text-slate-500">{detail.version}</span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">{detail.title}</h2>
            <p className="mt-1 text-xs text-slate-500">{detail.subtitle}</p>
            <p className="mt-3 text-sm leading-relaxed text-slate-700">{detail.summary}</p>
            <p className="mt-3 rounded-lg bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
              <span className="font-medium">适用边界：</span>{detail.scopeNote}
            </p>

            {detail.meta?.gbEffects && typeof detail.meta.gbEffects === 'object' && (
              <div className="mt-4 overflow-hidden rounded-lg border border-slate-200">
                <p className="bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">GB 14881-2025 重点条款效力要点（摘要提示，措辞以官方原文为准）</p>
                <table className="w-full text-left text-xs">
                  <tbody>
                    {Object.entries(detail.meta.gbEffects as Record<string, string>).map(([clause, effect]) => (
                      <tr key={clause} className="border-t border-slate-100">
                        <td className="w-24 shrink-0 bg-slate-50/50 px-3 py-2 font-medium text-slate-700">{clause}</td>
                        <td className="px-3 py-2 text-slate-700">{effect}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {Array.isArray(detail.meta?.links) && (
              <div className="mt-3 flex flex-wrap gap-3 text-xs">
                {(detail.meta.links as { label: string; url: string }[]).map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                    {l.label} ↗
                  </a>
                ))}
              </div>
            )}
            {detail.sourceUrl && (
              <div className="mt-3 text-xs">
                <a href={detail.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline">
                  {detail.sourceLabel || '官方来源入口'} ↗
                </a>
              </div>
            )}
          </>
        )}
      </div>

      {view.rulePrefix && rules.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">关联候选核查规则（{rules.length} 条 · 内部方法提示卡）</h3>
          <p className="mt-1 text-xs text-slate-500">点击“展开”查看触发条件与例外说明。规则为候选提示，不替代原文条文。</p>
          <div className="mt-3 space-y-2">
            {rules.map((r) => {
              const open = Boolean(openRuleIds[r.id]);
              return (
                <div key={r.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-slate-900">{r.title}</p>
                    <button
                      type="button"
                      onClick={() => setOpenRuleIds((prev) => ({ ...prev, [r.id]: !prev[r.id] }))}
                      className="shrink-0 text-brand-700 underline"
                    >
                      {open ? '收起' : '展开'}
                    </button>
                  </div>
                  <p className="mt-1 text-slate-500">{r.citation}</p>
                  {open && <div className="mt-2"><ReadableMeta meta={r.meta} /></div>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Generic List Browse (PRP / Guides / Refs) ---------------- */

function ListBrowseView({ view }: { view: Extract<BrowseView, { kind: 'LIST' }> }) {
  const [items, setItems] = useState<KnowledgeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ category: view.category, limit: '50' });
    if (view.kindParam) qs.set('kind', view.kindParam);
    fetch(`/api/knowledge/catalog?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => r.json() as Promise<CatalogResponse>)
      .then((j) => {
        if (cancelled) return;
        let filtered = j.items;
        if (view.title.startsWith('ISO 22002-1:')) {
          filtered = j.items.filter((i) => i.citation.startsWith('ISO 22002-1:'));
        } else if (view.title.startsWith('ISO 22002-100:')) {
          filtered = j.items.filter((i) => i.citation.startsWith('ISO 22002-100:'));
        }
        setItems(filtered);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view.category, view.kindParam, view.title]);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-base font-bold text-slate-900">{view.title} <span className="ml-1 text-xs font-normal text-slate-500">（{items.length || '…'} 条）</span></h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">{view.note}</p>
      </div>
      {loading && <p className="text-xs text-slate-500">正在加载…</p>}
      {items.map((item) => {
        const open = Boolean(openIds[item.id]);
        return (
          <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-medium text-brand-700">{item.citation}</p>
            <h3 className="mt-1 text-sm font-semibold text-slate-900">{item.title}</h3>
            <p className={`mt-2 text-xs leading-relaxed text-slate-700 ${open ? '' : 'line-clamp-2'}`}>{item.summary}</p>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              {item.sourceUrl ? (
                <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-700 underline">
                  {item.sourceLabel || '官方入口'} ↗
                </a>
              ) : <span />}
              <button
                type="button"
                onClick={() => setOpenIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {open ? '收起明细' : '查看明细'}
              </button>
            </div>
            {open && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <p className="mb-2 text-[11px] leading-relaxed text-slate-500">适用边界：{item.scopeNote}</p>
                {getPracticeChain(item) && <ApplicabilityCheck item={item} />}
                <ReadableMeta meta={item.meta} />
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

/* ---------------- Seafood Matrix Table ---------------- */

const SPECIES_CHIPS = [
  { label: '三文鱼', q: '三文鱼' },
  { label: '金枪鱼', q: '金枪鱼' },
  { label: '鳕鱼', q: '鳕鱼' },
  { label: '虾', q: '虾' },
  { label: '蟹', q: '蟹' },
  { label: '牡蛎', q: '牡蛎' },
  { label: '扇贝', q: '扇贝' },
  { label: '蛤蜊', q: '蛤蜊' },
];

function MatrixTableView() {
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [table, setTable] = useState('');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<KnowledgeListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(input.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [input]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({
      category: 'GUIDE_HAZARD',
      kind: 'SEAFOOD_MATRIX_ROW',
      limit: String(MATRIX_PAGE_SIZE),
      offset: String(offset),
    });
    const combinedQ = [q, table].filter(Boolean).join(' ');
    if (combinedQ) qs.set('q', combinedQ);
    fetch(`/api/knowledge/catalog?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => r.json() as Promise<CatalogResponse>)
      .then((j) => {
        if (cancelled) return;
        setRows(j.items);
        setTotal(j.total);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [q, table, offset]);

  const from = total > 0 ? offset + 1 : 0;
  const to = Math.min(total, offset + MATRIX_PAGE_SIZE);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">FDA 水产品指南 · 物种与加工危害矩阵</h2>
          <select
            value={table}
            onChange={(e) => {
              setTable(e.target.value);
              setOffset(0);
            }}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="">全部表（3-2 / 3-3 / 3-4）</option>
            <option value="3-2">表 3-2 脊椎动物物种</option>
            <option value="3-3">表 3-3 无脊椎动物物种</option>
            <option value="3-4">表 3-4 加工/包装危害</option>
          </select>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-amber-900">
          非约束性参考指南（非 21 CFR 123 法规正文）；空白格不等于排除危害，标记项也不等于自动判定显著危害或 CCP。页码对应 2022 年 6 月版官方 PDF。
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="本矩阵内检索：市售名 / 拉丁名 / 章节代码（如 salmon、tuna、C7）"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-brand-500 focus:outline-none"
          />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500">常用物种：</span>
          {SPECIES_CHIPS.map((c) => (
            <button
              key={c.label}
              type="button"
              onClick={() => setInput(c.q)}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${
                input === c.q ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {c.label}
            </button>
          ))}
          {input && (
            <button type="button" onClick={() => setInput('')} className="ml-1 text-xs text-brand-700 underline">
              清除物种筛选
            </button>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 text-xs text-slate-600">
          <span>共 {total} 行{total > 0 ? `，显示第 ${from}–${to} 行` : ''}{loading ? '（加载中…）' : ''}</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - MATRIX_PAGE_SIZE))} className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40">上一页</button>
            <button type="button" disabled={offset + MATRIX_PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + MATRIX_PAGE_SIZE)} className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-40">下一页</button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2.5 font-semibold">市售名（英文）</th>
                <th className="px-3 py-2.5 font-semibold">拉丁学名</th>
                <th className="px-3 py-2.5 font-semibold">定位</th>
                <th className="px-3 py-2.5 font-semibold">指南标记危害主题</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const marks = Array.isArray(r.meta.markLabels) ? (r.meta.markLabels as string[]) : [];
                return (
                  <tr key={r.id} className="align-top hover:bg-slate-50/70">
                    <td className="max-w-[240px] px-3 py-2.5 font-medium text-slate-900">{String(r.meta.market ?? r.title)}</td>
                    <td className="max-w-[200px] px-3 py-2.5 italic text-slate-600">{String(r.meta.latin ?? '')}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                      <div>表 {String(r.meta.table)}</div>
                      <div className="text-[11px] text-slate-400">PDF p.{String(r.meta.pdfPage)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {marks.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {marks.map((m, idx) => (
                            <span key={idx} className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-950">{m}</span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">本行未标记特定章节（不等于排除危害）</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!loading && rows.length === 0 && <p className="p-6 text-center text-xs text-slate-500">该条件下未找到匹配物种，请更换英文名或清除筛选。</p>}
      </div>
    </div>
  );
}

/* ---------------- Controls Grid ---------------- */

function ControlsGridView() {
  const [items, setItems] = useState<KnowledgeListItem[]>([]);
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/knowledge/catalog?category=CONTROL_BASIS&limit=50', { cache: 'no-store' })
      .then((r) => r.json() as Promise<CatalogResponse>)
      .then((j) => setItems(j.items))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-base font-bold text-slate-900">控制措施与依据卡 <span className="ml-1 text-xs font-normal text-slate-500">（{items.length || '…'} 项）</span></h2>
        <p className="mt-1 text-xs text-slate-600">每项给出控制目标、适用条件、确认与持续验证思路和能力边界；定位码是复核提示，不代表标准强制要求该措施。</p>
      </div>
      {loading && <p className="text-xs text-slate-500">正在加载…</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => {
          const open = Boolean(openIds[item.id]);
          const meta = item.meta;
          return (
            <article key={item.id} className="flex flex-col rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-[11px] font-medium text-brand-700">{String(meta.code ?? '')} · {String(meta.group ?? '')}</p>
              <h3 className="mt-1 text-sm font-semibold text-slate-900">{String(meta.name ?? item.title)}</h3>
              <p className="mt-1.5 text-xs text-slate-700"><span className="font-medium">目标：</span>{String(meta.goal ?? '')}</p>
              <p className="mt-1 text-xs text-slate-500 line-clamp-2"><span className="font-medium">局限：</span>{String(meta.limit ?? '')}</p>
              {open && (
                <div className="mt-2 border-t border-slate-100 pt-2 text-xs leading-relaxed text-slate-600">
                  <p><strong>适用条件：</strong>{String(meta.scope ?? '')}</p>
                  <p className="mt-1"><strong>确认思路：</strong>{String(meta.validation ?? '')}</p>
                  <p className="mt-1"><strong>持续验证：</strong>{String(meta.verification ?? '')}</p>
                  <p className="mt-1 text-slate-400">{item.locator}</p>
                </div>
              )}
              <button
                type="button"
                onClick={() => setOpenIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                className="mt-3 self-start text-xs font-medium text-brand-700 hover:underline"
              >
                {open ? '收起详情' : '查看确认/验证与边界'}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Readable Meta Details (never raw JSON dump) ---------------- */

function ApplicabilityCheck({ item }: { item: KnowledgeListItem }) {
  const [facts, setFacts] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, EvidenceState>>({});
  const chain = getPracticeChain(item);
  const conditions = applicabilityConditions(item.id);
  if (!conditions || !chain) return null;
  const result = assessKnowledgeApplicability(item.id, chain, { facts, evidence });
  return (
    <details className="mt-3 rounded-md border border-slate-200 p-3 text-xs text-slate-700">
      <summary className="cursor-pointer font-semibold">核对这条指引是否适用</summary>
      <p className="mt-2">请按现场事实选择，不从检索问句或法域筛选推定。此处不保存、不核验记录，也不判定合规或 CCP／OPRP。</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {conditions.map(row => (
          <label key={row.id} className="grid gap-1">
            <span>{row.label}</span>
            <select className="rounded border border-slate-300 bg-white p-1" value={facts[row.id] ?? ''}
              onChange={event => { const value = event.target.value; setFacts(prev => ({ ...prev, [row.id]: value })); setEvidence({}); }}>
              <option value="">未确认／不清楚</option>
              {row.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="mt-3 space-y-1" aria-live="polite">
        {result.status === 'out-of-scope' && <p><strong>不套用该指引：</strong>{result.conflicts.map(row => row.label).join('；')}。这不是排除危害的结论。</p>}
        {result.status === 'needs-facts' && <p><strong>现场事实待补：</strong>{result.factGaps.map(row => row.label).join('；')}。</p>}
        {result.status === 'needs-evidence' && <p><strong>现场证据待核：</strong>{result.evidenceGaps.length} 项未查明或已知缺失。</p>}
        {result.status === 'ready-for-review' && <p><strong>可进入人工复核：</strong>仅表示你已标记资料可提供，不证明资料充分、真实或控制有效。</p>}
      </div>
      {(result.status === 'needs-evidence' || result.status === 'ready-for-review') && (
        <div className="mt-2 grid gap-2">
          {chain.links.map(link => (
            <label key={link.id} className="grid gap-1">
              <span><strong>{link.control}：</strong>{link.evidence}</span>
              <select className="rounded border border-slate-300 bg-white p-1" value={evidence[link.id] ?? 'unreviewed'}
                onChange={event => { const value = event.target.value as EvidenceState; setEvidence(prev => ({ ...prev, [link.id]: value })); }}>
                <option value="unreviewed">尚未核查</option>
                <option value="missing">已核查，资料缺失</option>
                <option value="provided">有资料可供人工复核</option>
              </select>
            </label>
          ))}
        </div>
      )}
    </details>
  );
}

function ReadableMeta({ meta }: { meta: Record<string, unknown> }) {
  const anchorPrefix = useId();
  if (!meta || Object.keys(meta).length === 0) return null;

  if (meta.kind === 'PRACTICE_RELATION') {
    const sources = meta.relatedItems as { id: string; title: string; locator?: string; natureLabel: string; sourceUrl?: string }[];
    const externalBasis = meta.externalBasis as { title: string; locator: string; natureLabel: string; url: string }[] | undefined;
    const chain = meta.practiceChain as PracticeChain | undefined;
    const basis = (ids: string[]) => sources.filter((source) => ids.includes(source.id)).map((source) => (
      <a key={source.id} href={`#practice-basis-${anchorPrefix}-${source.id}`} className="mr-2 underline">{source.title}</a>
    ));
    return (
      <div className="space-y-1 text-xs">
        {chain && (
          <section className="mb-3 space-y-2 rounded-md border p-3" aria-label="产品与危害控制证据链">
            <p><strong>关联链</strong> · {chain.scope.kind === 'FDA_REFERENCE' ? 'FDA 资料适用场景参考' : '项目核查方法'}</p>
            <p><strong>对象：</strong>{chain.subject.label} → <strong>工序：</strong>{chain.process.label} → <strong>危害：</strong>{chain.hazard.label}</p>
            <p><strong>使用前核实：</strong>{chain.process.precondition}</p>
            <p><strong>危害依据：</strong>{basis(chain.hazard.basisIds)}</p>
            <ul className="list-disc space-y-1 pl-4">
              {chain.links.map((link) => (
                <li key={link.id}><strong>{link.control}：</strong>{link.evidence}<div>依据：{basis(link.basisIds)}</div></li>
              ))}
            </ul>
            <p><strong>适用边界：</strong>{chain.scope.exclusions.join(' ')}</p>
            <p>以上是应核查的证据，不代表已取得企业记录或已确认控制有效。</p>
          </section>
        )}
        <strong>关联依据（复用现有目录）</strong>
        <ul className="list-disc space-y-1 pl-4">
          {sources.map((source) => (
            <li key={source.id} id={chain ? `practice-basis-${anchorPrefix}-${source.id}` : undefined}>
              {source.sourceUrl ? (
                <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{source.title}</a>
              ) : source.title}
              <span> · {source.natureLabel}{source.locator ? ` · ${source.locator}` : ''}</span>
            </li>
          ))}
        </ul>
        {externalBasis?.length ? (
          <div className="space-y-1 pt-2">
            <strong>补充外部依据（不收录正文）</strong>
            <ul className="list-disc space-y-1 pl-4">
              {externalBasis.map((source) => (
                <li key={source.url}>
                  <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{source.title}</a>
                  <span> · {source.natureLabel} · {source.locator}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    );
  }

  if (meta.kind === 'FSIS_GUIDE_SECTION') {
    const anchors = Array.isArray(meta.cfrAnchors) ? (meta.cfrAnchors as string[]) : [];
    return (
      <div className="mb-2 space-y-1 rounded-lg bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
        <p><strong>所属单元：</strong>{String(meta.unitTitleZh || '')} · <strong>编号：</strong>{String(meta.secNum || '')} · <strong>PDF 页码：</strong>第 {String(meta.pdfPageStart || '')}–{String(meta.pdfPageEnd || '')} 页</p>
        <p><strong>状态与来源：</strong>USDA FSIS 肉禽指南（非约束性参考，非 9 CFR 416/417 法规正文） · 快照日期 {String(meta.capturedOn || '')}</p>
        <p><strong>9 CFR 416/417 对照条款（建议核对）：</strong>{anchors.length ? anchors.map((a) => `§${a}`).join('、') : '—'}</p>
        {typeof meta.sourceUrl === 'string' && (
          <a href={meta.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-brand-700 underline">FSIS 官方指南链接 ↗</a>
        )}
      </div>
    );
  }

  if (meta.kind === 'FDA_SEAFOOD_GUIDE_SECTION') {
    const anchors = Array.isArray(meta.cfrAnchors) ? (meta.cfrAnchors as string[]) : [];
    return (
      <div className="mb-2 space-y-1 rounded-lg bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
        <p><strong>所属单元：</strong>{String(meta.unitTitleZh || '')} · <strong>编号：</strong>{String(meta.secNum || '')} · <strong>PDF 页码：</strong>第 {String(meta.pdfPageStart || '')}–{String(meta.pdfPageEnd || '')} 页</p>
        <p><strong>状态与来源：</strong>FDA 水产品指南（非约束性参考，非 21 CFR 123 法规正文） · 快照复制日期 {String(meta.capturedOn || '')}</p>
        <p><strong>21 CFR Part 123 对照条款（建议核对）：</strong>{anchors.length ? anchors.map((a) => `§${a}`).join('、') : '—'}</p>
        {typeof meta.sourceUrl === 'string' && (
          <a href={meta.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-brand-700 underline">FDA 官方指南页面 ↗</a>
        )}
      </div>
    );
  }

  if (meta.kind === 'FDA_PCHF_SECTION') {
    const anchors = Array.isArray(meta.cfrAnchors) ? (meta.cfrAnchors as string[]) : [];
    return (
      <div className="mb-2 space-y-1 rounded-lg bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-950">
        <p><strong>所属章节：</strong>{String(meta.unitTitleZh || '')} · <strong>小节号：</strong>{String(meta.secNum || '')}</p>
        <p><strong>状态与来源：</strong>{String(meta.statusLabel || 'FDA 草案指南（非约束性建议）')} · 快照复制日期 {String(meta.capturedOn || '')}</p>
        <p><strong>21 CFR 强制条款对照（建议核对）：</strong>{anchors.length ? anchors.map((a) => `§${a}`).join('、') : '—'}</p>
        {typeof meta.sourceUrl === 'string' && (
          <a href={meta.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-brand-700 underline">下载该章 FDA 官方 PDF ↗</a>
        )}
      </div>
    );
  }

  if (meta.kind === 'METHOD_RULE') {
    const when = Object.entries((meta.when as Record<string, boolean>) || {});
    return (
      <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p><strong>触发前提：</strong>{when.length ? when.map(([k, v]) => `${k}=${v ? '成立' : '不成立'}`).join('；') : '通用核对项（无特殊触发前提）'}</p>
        <p><strong>需核对要点：</strong>{((meta.need as string[]) || []).join('、')}</p>
        <p><strong>典型缺口提示：</strong>{String(meta.hit || '')}</p>
        <p><strong>例外与替代说明：</strong>{String(meta.exception || '')}</p>
      </div>
    );
  }

  if (meta.kind === 'PRP_PROMPT') {
    const ev = (meta.evidenceExamples || {}) as { document?: string; execution?: string; effectiveness?: string };
    return (
      <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p><strong>适用场景：</strong>{String(meta.scope || '')}</p>
        <p><strong>文件/制度证据示例：</strong>{ev.document || '—'}</p>
        <p><strong>现场执行证据示例：</strong>{ev.execution || '—'}</p>
        <p><strong>效果验证证据示例：</strong>{ev.effectiveness || '—'}</p>
        <p><strong>复核对象提示：</strong>{((meta.names as string[]) || []).join('、')}</p>
      </div>
    );
  }

  if (meta.kind === 'GUIDE_OVERVIEW') {
    return (
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        {typeof meta.originNote === 'string' && <p><strong>来源登记说明：</strong>{meta.originNote}</p>}
        {typeof meta.localArchiveVerified === 'boolean' && (
          <p><strong>本地 PDF 原件状态：</strong>{meta.localArchiveVerified ? '当前环境已核验本地原件 SHA-256' : '当前运行环境未附本地 PDF 原件（结构化参考条目与官方链接仍可正常使用）'}</p>
        )}
        {Array.isArray(meta.links) && (
          <div className="flex flex-wrap gap-3">
            {(meta.links as { label: string; url: string }[]).map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{l.label} ↗</a>
            ))}
          </div>
        )}
        {Array.isArray(meta.sections) && (
          <div>
            <p className="mb-1 font-medium">章节页码导航（封面计为第 1 页）：</p>
            <div className="grid max-h-56 gap-1 overflow-y-auto rounded bg-white p-2 text-[11px] sm:grid-cols-2">
              {(meta.sections as { id: string; first: number; last: number; label: string }[]).map((s) => (
                <span key={s.id}>[{s.id}] {s.label}（p.{s.first}–{s.last}）</span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (meta.kind === 'GUIDE_HAZARD_REF') {
    return (
      <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p><strong>条件与理由：</strong>{String(meta.reason || '')}（触发条件：{Object.keys((meta.when as Record<string, boolean>) || {}).join('、')}）</p>
        <div className="space-y-1">
          <strong>引用指南出处：</strong>
          {((meta.refs as { title: string; locator: string; url: string }[]) || []).map((r, i) => (
            <p key={i} className="pl-2">
              · <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">{r.title}</a>（{r.locator}）
            </p>
          ))}
        </div>
      </div>
    );
  }

  if (meta.kind === 'STANDARD_OVERVIEW') {
    return (
      <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        {typeof meta.published === 'string' && meta.published ? <p>发布日期：{meta.published}</p> : null}
        {typeof meta.effectiveFrom === 'string' && meta.effectiveFrom ? <p>实施日期：{meta.effectiveFrom}</p> : null}
        {meta.ruleCount !== undefined && <p>内置候选核查规则数：{String(meta.ruleCount)}</p>}
      </div>
    );
  }

  if (meta.kind === 'APP1_MATRIX_ROW') {
    const marks = Object.entries((meta.marks as Record<string, string>) || {});
    const colZh = (meta.columnZh || {}) as Record<string, string>;
    const fns = Object.entries((meta.footnotes as Record<string, string>) || {});
    return (
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p>
          <strong>所属表：</strong>{String(meta.tableLabel || '')}（{String(meta.foodGroupZh || '')} · {String(meta.foodGroupEn || '')}） · <strong>官方 PDF 页码：</strong>p.{String(meta.pdfPage ?? '')}
        </p>
        <p><strong>储藏条件：</strong>{String(meta.storageEn || '—')}　<strong>原表备注：</strong>{String(meta.commentsEn || '—')}</p>
        <div>
          <strong>已标记危害（X）：</strong>
          {marks.length ? (
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {marks.map(([col, tok]) => (
                <li key={col} className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-950">
                  {colZh[col] ?? col}（{col}）：{tok}
                </li>
              ))}
            </ul>
          ) : <span> 本行无 X 标记（空白不等于排除危害）。</span>}
        </div>
        {fns.length > 0 && (
          <div>
            <strong>引用脚注原文：</strong>
            <ul className="mt-1 space-y-1">
              {fns.map(([num, text]) => <li key={num} className="pl-2 text-slate-600">脚注 {num}：{text}</li>)}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-amber-900">X 标记为 FDA 草案提示，不等于显著危害判定；本卡不预填 S/L、不自动判 CCP/OPRP。</p>
      </div>
    );
  }

  if (meta.kind === 'APP1_FOOD_GROUP') {
    const fns = Object.entries((meta.footnotes as Record<string, string>) || {});
    const related = Array.isArray(meta.relatedTableCodes) ? (meta.relatedTableCodes as string[]) : [];
    const narrative = Array.isArray(meta.narrativeEn) ? (meta.narrativeEn as string[]) : [];
    return (
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p><strong>表格/组标识：</strong>{String(meta.tableLabel || '')} · {String(meta.tableTitleEn || '')}</p>
        <p><strong>官方 PDF 页码范围：</strong>p.{String(meta.pdfFirst ?? '')}–{String(meta.pdfLast ?? '')}（草案，复制日期 {String(meta.snapshotDate || '')}）</p>
        {meta.mode === 'narrative' && (
          <div className="space-y-1 rounded bg-white p-2 text-slate-800">
            <p><strong>叙述原文要点（该组无独立 X 标记表，参考表：{related.map((c) => `Table ${c}`).join('、') || '—'}）：</strong></p>
            {narrative.slice(0, 8).map((p, i) => <p key={i}>{p}</p>)}
          </div>
        )}
        {fns.length > 0 && (
          <p><strong>本表脚注条数：</strong>{fns.length} 条（点击上方“在矩阵视图中打开”查看完整矩阵与全部脚注原文）。</p>
        )}
      </div>
    );
  }

  if (meta.kind === 'FSIS_STEP') {
    const questions = Array.isArray(meta.questionsEn) ? (meta.questionsEn as string[]) : [];
    const scopes = Array.isArray(meta.scopeEntries) ? (meta.scopeEntries as { categoriesEn?: string[] }[]) : [];
    return (
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p><strong>英文工序名：</strong>{String(meta.stepEn || '')}</p>
        <p><strong>PDF 页码：</strong>p.{String(meta.pdfFirst ?? '')}–{String(meta.pdfLast ?? '')} · <strong>行数：</strong>{String(meta.rowCount ?? '')}</p>
        <p className="text-amber-900"><strong>来源状态：</strong>{String(meta.originNote || '')}</p>
        {scopes.length > 0 && (
          <p><strong>适用产品类别：</strong>{Array.from(new Set(scopes.flatMap((s) => s.categoriesEn ?? []))).join('、')}</p>
        )}
        {questions.length > 0 && (
          <div>
            <strong>建议核查问题（原文）：</strong>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {questions.map((q, i) => <li key={i}>{q}</li>)}
            </ul>
          </div>
        )}
      </div>
    );
  }

  if (meta.kind === 'FSIS_HAZARD_ROW') {
    const hb = Array.isArray(meta.hazardBulletsEn) ? (meta.hazardBulletsEn as string[]) : [];
    const cb = Array.isArray(meta.controlsBulletsEn) ? (meta.controlsBulletsEn as string[]) : [];
    return (
      <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
        <p><strong>工序：</strong>{String(meta.stepZh || '')}（{String(meta.stepEn || '')}） · <strong>PDF 页码：</strong>p.{String(meta.pdfPage ?? '')}</p>
        <p><strong>危害类别：</strong>{String(meta.hazardTypeZh || '')}{meta.sharedRow ? ' · 控制措施跨行共享' : ''}</p>
        <div>
          <strong>潜在危害原文：</strong>
          {meta.noCommonHazard ? (
            <p className="mt-0.5">No common hazard. <span className="text-amber-800">（仅为原文措辞，不等于排除危害）</span></p>
          ) : (
            <ul className="mt-1 space-y-0.5 pl-2">{hb.map((x, i) => <li key={i}>· {x}</li>)}</ul>
          )}
        </div>
        {cb.length > 0 && (
          <div>
            <strong>常见控制参考要点原文：</strong>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{cb.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}
        <p className="text-[11px] text-amber-900">来源状态：{String(meta.originNote || '')}。列举不等于显著危害或 CCP/OPRP 结论。</p>
      </div>
    );
  }

  // Safe human-readable key/value list for any remaining card meta (no raw JSON).
  const entries = Object.entries(meta).filter(([k, v]) => k !== 'kind' && typeof v !== 'object');
  if (entries.length === 0) return null;
  return (
    <dl className="grid gap-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-700 sm:grid-cols-2">
      {entries.map(([k, v]) => (
        <div key={k}><dt className="inline font-medium text-slate-500">{k}：</dt><dd className="inline">{String(v)}</dd></div>
      ))}
    </dl>
  );
}
