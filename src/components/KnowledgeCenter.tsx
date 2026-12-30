'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CONTENT_NATURE_LABELS,
  KNOWLEDGE_CATEGORIES,
  KNOWLEDGE_REGIMES,
  knowledgeCategoryLabels,
  knowledgeRegimeLabels,
  type KnowledgeCategory,
  type KnowledgeItem,
  type KnowledgeListItem,
  type KnowledgeRegime,
} from '@/domain/knowledge/knowledgeCatalog';

type RegulationPartMeta = {
  part: string;
  cfrTitle: string;
  titleEn: string;
  titleZh: string;
  authority: string;
  scopeZh: string;
  url: string;
  sha256: string;
  snapshotDates: string[];
  sectionCount: number;
};

type CatalogResponse = {
  items: KnowledgeListItem[];
  total: number;
  offset: number;
  limit: number;
  hasNext: boolean;
  byCategory: Record<KnowledgeCategory, number>;
  regulationParts: RegulationPartMeta[];
  categoryLabels: Record<KnowledgeCategory, string>;
};

const PAGE_SIZE = 15;

const natureBadgeStyle: Record<string, string> = {
  OFFICIAL_ECFR_TEXT: 'bg-sky-100 text-sky-900 border-sky-200',
  CLAUSE_LOCATOR_METHOD: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  AUDIT_PROMPT_CARD: 'bg-violet-50 text-violet-900 border-violet-200',
  NON_BINDING_GUIDE: 'bg-amber-50 text-amber-950 border-amber-200',
  CONTROL_BASIS_CARD: 'bg-slate-100 text-slate-800 border-slate-200',
};

function sortParts(parts: RegulationPartMeta[]): RegulationPartMeta[] {
  return [...parts].sort((a, b) => Number(a.part) - Number(b.part));
}

export default function KnowledgeCenter({
  initialCategory = 'ALL',
  initialPart = '',
  initialQuery = '',
}: {
  initialCategory?: string;
  initialPart?: string;
  initialQuery?: string;
}) {
  const validInitialCategory = KNOWLEDGE_CATEGORIES.includes(initialCategory as KnowledgeCategory)
    ? (initialCategory as KnowledgeCategory)
    : 'ALL';

  const [category, setCategory] = useState<KnowledgeCategory | 'ALL'>(validInitialCategory);
  const [regime, setRegime] = useState<KnowledgeRegime | 'ALL'>('ALL');
  const [part, setPart] = useState<string>(initialPart);
  const [input, setInput] = useState(initialQuery);
  const [q, setQ] = useState(initialQuery);
  const [offset, setOffset] = useState(0);

  const [data, setData] = useState<CatalogResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [needLogin, setNeedLogin] = useState(false);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [details, setDetails] = useState<Record<string, KnowledgeItem>>({});
  const [detailLoading, setDetailLoading] = useState<Record<string, boolean>>({});

  const parts = useMemo(() => sortParts(data?.regulationParts ?? []), [data]);

  const load = useCallback(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (category !== 'ALL') qs.set('category', category);
    if (regime !== 'ALL') qs.set('regime', regime);
    if (part) qs.set('part', part);
    if (q) qs.set('q', q);
    qs.set('limit', String(PAGE_SIZE));
    qs.set('offset', String(offset));

    fetch(`/api/knowledge/catalog?${qs.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (res.status === 401) {
          if (!cancelled) {
            setNeedLogin(true);
            setData(null);
          }
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as CatalogResponse;
        if (!cancelled) {
          setData(json);
          setNeedLogin(false);
          // If current page offset went past total after narrowing filters, clamp back to 0.
          if (json.total > 0 && json.items.length === 0 && offset > 0) setOffset(0);
        }
      })
      .catch(() => {
        if (!cancelled) setError('知识库检索请求失败，请稍后重试。');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, regime, part, q, offset]);

  useEffect(() => load(), [load]);

  function toggleDetail(item: KnowledgeListItem) {
    const next = !expanded[item.id];
    setExpanded((prev) => ({ ...prev, [item.id]: next }));
    if (next && item.hasFullText && !details[item.id] && !detailLoading[item.id]) {
      setDetailLoading((prev) => ({ ...prev, [item.id]: true }));
      fetch(`/api/knowledge/catalog?detail=${encodeURIComponent(item.id)}`, { cache: 'no-store' })
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          const json = (await res.json()) as { detail: KnowledgeItem };
          setDetails((prev) => ({ ...prev, [item.id]: json.detail }));
        })
        .catch(() => {
          setError('原文全文加载失败，请重试展开。');
        })
        .finally(() => {
          setDetailLoading((prev) => ({ ...prev, [item.id]: false }));
        });
    }
  }

  const from = data && data.total > 0 ? data.offset + 1 : 0;
  const to = data ? Math.min(data.total, data.offset + data.limit) : 0;

  return (
    <div className="space-y-5">
      {/* Legend of content nature — helps users never confuse regulation text with guidance or prompts. */}
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">五类资料的来源性质与适用边界（请先看这里）</h2>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-xs">
            <span className="font-semibold text-sky-950">{CONTENT_NATURE_LABELS.OFFICIAL_ECFR_TEXT}</span>
            <p className="mt-1 leading-relaxed text-sky-900/90">
              21 CFR Part 117/120/123、9 CFR Part 416/417 共 5 部法规的英文条文全文（官方 XML 快照 SHA-256 锁定）；中文标题/要点为辅助摘译，法律解释以英文原文为准。
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs">
            <span className="font-semibold text-emerald-950">{CONTENT_NATURE_LABELS.CLAUSE_LOCATOR_METHOD}</span>
            <p className="mt-1 leading-relaxed text-slate-700">
              GB 14881-2025、GB 2760-2024、GB 7718-2025、GB 5749-2022、CXC 1-1969 (2022) 等的条款定位与候选核查规则。受版权保护的标准不复制全文，请通过官方链接获取正版。
            </p>
          </div>
          <div className="rounded-lg border border-violet-200 bg-violet-50/40 p-3 text-xs">
            <span className="font-semibold text-violet-950">{CONTENT_NATURE_LABELS.AUDIT_PROMPT_CARD}</span>
            <p className="mt-1 leading-relaxed text-slate-700">
              ISO 22002-1/100:2025 相关前提方案审核提示与 ISO 22000/FSSC V7 换版导航。属于审核提示卡而非标准原文翻译；现行 ISO 22000 本体仍为 2018 版，DIS 草案不作审核依据。
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
            <span className="font-semibold text-amber-950">{CONTENT_NATURE_LABELS.NON_BINDING_GUIDE}</span>
            <p className="mt-1 leading-relaxed text-slate-700">
              FDA 水产品指南（2022）、PCHF 指南参考出处（含草案登记说明）、FSIS 指南与 Codex 规范参考。指南不具法规强制力，矩阵空白标记不等于排除危害。
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <span className="font-semibold text-slate-900">{CONTENT_NATURE_LABELS.CONTROL_BASIS_CARD}</span>
            <p className="mt-1 leading-relaxed text-slate-700">
              控制措施的作用目标、适用条件、确认与持续验证思路和能力边界。定位码是复核提示，不代表标准强制要求该措施，也不代表已在企业验证。
            </p>
          </div>
        </div>
      </section>

      {/* Filters */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            setOffset(0);
            setQ(input.trim());
          }}
        >
          <input
            type="search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="跨库检索：条款号（117.130）、关键词（寄生虫 / 5-log / SSOP）、物种（三文鱼 或 salmon）、标准号（GB 14881-2025）"
            maxLength={160}
            className="flex-1 rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-brand-600 px-5 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            检索知识库
          </button>
          {(q || input) && (
            <button
              type="button"
              onClick={() => {
                setInput('');
                setQ('');
                setOffset(0);
              }}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              清空
            </button>
          )}
        </form>

        {/* Category tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => {
              setCategory('ALL');
              setPart('');
              setOffset(0);
            }}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              category === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            全部类别{data ? `（${data.byCategory ? Object.values(data.byCategory).reduce((a, b) => a + b, 0) : 0}）` : ''}
          </button>
          {KNOWLEDGE_CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setCategory(c);
                if (c !== 'REGULATION_TEXT') setPart('');
                setOffset(0);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                category === c ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {knowledgeCategoryLabels[c]}
              {data ? `（${data.byCategory[c] ?? 0}）` : ''}
            </button>
          ))}
        </div>

        {/* Regime filter */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-600">法域 / 体系：</span>
          <button
            type="button"
            onClick={() => {
              setRegime('ALL');
              setOffset(0);
            }}
            className={`rounded-full border px-2.5 py-1 text-xs ${
              regime === 'ALL' ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-50'
            }`}
          >
            全部
          </button>
          {KNOWLEDGE_REGIMES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRegime(r);
                setOffset(0);
              }}
              className={`rounded-full border px-2.5 py-1 text-xs ${
                regime === r ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
            >
              {knowledgeRegimeLabels[r]}
            </button>
          ))}
        </div>

        {/* Regulation part quick filter */}
        {parts.length > 0 && (category === 'REGULATION_TEXT' || category === 'ALL') && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-sky-50/60 p-2.5">
            <span className="text-xs font-medium text-sky-950">法规部速选（全文）：</span>
            <button
              type="button"
              onClick={() => {
                setPart('');
                setOffset(0);
              }}
              className={`rounded border px-2.5 py-1 text-xs font-medium ${
                part === '' ? 'border-sky-700 bg-sky-700 text-white' : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100'
              }`}
            >
              全部 5 部
            </button>
            {parts.map((p) => (
              <button
                key={p.part}
                type="button"
                title={`${p.titleZh}｜${p.scopeZh}`}
                onClick={() => {
                  setCategory('REGULATION_TEXT');
                  setPart(p.part);
                  setOffset(0);
                }}
                className={`rounded border px-2.5 py-1 text-xs font-medium ${
                  part === p.part ? 'border-sky-700 bg-sky-700 text-white' : 'border-sky-200 bg-white text-sky-900 hover:bg-sky-100'
                }`}
              >
                {p.cfrTitle}（{p.sectionCount}）
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Result list */}
      {needLogin && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-center">
          <p className="text-sm font-medium text-amber-950">知识库检索需登录后使用，以保护访问并记录来源版本。</p>
          <Link
            href="/login?callbackUrl=/knowledge"
            className="mt-4 inline-block rounded-lg bg-brand-600 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            登录后进入知识库
          </Link>
        </div>
      )}

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">{error}</div>}

      {data && !needLogin && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              匹配 <strong className="text-slate-900">{data.total}</strong> 条
              {data.total > 0 ? `，当前显示第 ${from}–${to} 条` : ''}
              {q ? `（关键词：${q}）` : ''}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, data.offset - PAGE_SIZE))}
                className="rounded border border-slate-300 px-3 py-1 text-xs font-medium disabled:opacity-40"
              >
                上一页
              </button>
              <button
                type="button"
                disabled={!data.hasNext || loading}
                onClick={() => setOffset(data.offset + PAGE_SIZE)}
                className="rounded border border-slate-300 px-3 py-1 text-xs font-medium disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          </div>

          {loading && <p className="text-xs text-slate-500">正在检索知识库…</p>}
          {!loading && data.items.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              未找到匹配条目。试试放宽法域/类别筛选，或改用英文市售名、条款号检索。
            </div>
          )}

          <div className="space-y-3">
            {data.items.map((item) => (
              <KnowledgeCard
                key={item.id}
                item={item}
                expanded={Boolean(expanded[item.id])}
                detail={details[item.id]}
                detailLoading={Boolean(detailLoading[item.id])}
                onToggle={() => toggleDetail(item)}
              />
            ))}
          </div>

          {data.total > PAGE_SIZE && (
            <div className="flex justify-center gap-3 pt-2">
              <button
                type="button"
                disabled={data.offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, data.offset - PAGE_SIZE))}
                className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium disabled:opacity-40"
              >
                上一页
              </button>
              <span className="self-center text-xs text-slate-500">
                第 {Math.floor(data.offset / PAGE_SIZE) + 1} / {Math.max(1, Math.ceil(data.total / PAGE_SIZE))} 页
              </span>
              <button
                type="button"
                disabled={!data.hasNext || loading}
                onClick={() => setOffset(data.offset + PAGE_SIZE)}
                className="rounded border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type RuleBrief = { id: string; clause: string; title: string; need: string[]; hit?: string; exception?: string };

function KnowledgeCard({
  item,
  expanded,
  detail,
  detailLoading,
  onToggle,
}: {
  item: KnowledgeListItem;
  expanded: boolean;
  detail?: KnowledgeItem;
  detailLoading: boolean;
  onToggle: () => void;
}) {
  const paragraphs = detail?.paragraphs ?? [];
  const meta = item.meta || {};
  const relatedRules = Array.isArray(meta.relatedRules) ? (meta.relatedRules as RuleBrief[]) : [];

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${natureBadgeStyle[item.contentNature] ?? 'bg-slate-100 text-slate-700'}`}>
              {item.natureLabel}
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{item.regimeLabel}</span>
            <span className="text-[11px] font-medium text-brand-700">{item.citation}</span>
          </div>
          <h3 className="mt-2 text-sm font-semibold text-slate-900 sm:text-base">{item.title}</h3>
          {item.subtitle && <p className="mt-0.5 text-xs text-slate-500">{item.subtitle}</p>}
        </div>
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-slate-700">{item.summary}</p>

      <p className="mt-2 rounded-md bg-amber-50/60 px-2.5 py-1.5 text-xs leading-relaxed text-amber-950">
        <span className="font-medium">适用对象与边界：</span>
        {item.scopeNote}
      </p>

      {meta.kind === 'PRP_PROMPT' && Array.isArray(meta.names) && (
        <div className="mt-2 text-xs text-slate-600">
          <span className="font-medium text-slate-700">复核对象提示：</span>
          {(meta.names as string[]).join('、')}
        </div>
      )}

      {(item.locator || item.version || item.sourceUrl) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          {item.locator && <span>定位：{item.locator}</span>}
          {item.version && <span>版本：{item.version}</span>}
          {item.snapshotDates && item.snapshotDates.length > 0 && (
            <span>快照时点：{item.snapshotDates.join(' / ')}</span>
          )}
          {item.sourceUrl && (
            <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline hover:text-brand-800">
              {item.sourceLabel || '官方出处入口'} ↗
            </a>
          )}
        </div>
      )}

      {item.hasFullText && (
        <div className="mt-3">
          <button
            type="button"
            onClick={onToggle}
            className="rounded-md bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100"
          >
            {expanded ? '收起官方英文条文原文' : `查看官方英文条文原文（${item.paragraphsCount ?? 0} 段）`}
          </button>
          {expanded && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
              <p className="mb-2 text-[11px] text-slate-500">
                官方 XML SHA-256：{item.sha256}
                <span className="ml-2">（中文标题与要点为辅助摘译；法律解释以以下英文原文为准）</span>
              </p>
              {detailLoading && <p className="text-xs text-slate-500">正在加载英文原文…</p>}
              {!detailLoading && paragraphs.length === 0 && (
                <p className="text-xs text-slate-500">未读取到段落内容，请收起后重新展开。</p>
              )}
              <div className="max-h-[480px] space-y-2 overflow-y-auto border-l-2 border-brand-200 pl-3 text-xs leading-relaxed text-slate-800">
                {paragraphs.map((p, idx) => (
                  <p key={idx} className="whitespace-pre-wrap break-words">
                    {p}
                  </p>
                ))}
              </div>

              {relatedRules.length > 0 && (
                <details className="mt-3 rounded bg-white p-2.5 text-xs">
                  <summary className="cursor-pointer font-medium text-slate-800">
                    关联候选核查规则提示（{relatedRules.length} 项 · previewOnly，不自动判定合规）
                  </summary>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-slate-700">
                    {relatedRules.map((r) => (
                      <li key={r.id}>
                        <strong>{r.id}（{r.clause}）</strong> {r.title}
                        <span className="block text-slate-600">需核：{(r.need || []).join('、')}</span>
                        {r.exception && <span className="block text-slate-500">例外/替代说明：{r.exception}</span>}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      {!item.hasFullText && item.meta && Object.keys(item.meta).length > 0 && (
        <details className="mt-2.5 text-xs">
          <summary className="cursor-pointer text-brand-700 hover:underline">展开该卡片的结构化明细（条款/章节/复核字段）</summary>
          <MetaDetail meta={item.meta} />
        </details>
      )}
    </article>
  );
}

function MetaDetail({ meta }: { meta: Record<string, unknown> }) {
  if (meta.kind === 'METHOD_RULE') {
    return (
      <div className="mt-2 space-y-1 rounded bg-slate-50 p-3 text-slate-700">
        <p>触发前提条件键：{Object.entries((meta.when as Record<string, boolean>) || {}).map(([k, v]) => `${k}=${v ? '是' : '否'}`).join('；') || '通用核对（无特殊触发前提）'}</p>
        <p>需核对要素：{((meta.need as string[]) || []).join('；')}</p>
        <p>典型缺口提示：{String(meta.hit || '')}</p>
        <p>允许的例外/替代说明：{String(meta.exception || '')}</p>
      </div>
    );
  }
  if (meta.kind === 'STANDARD_OVERVIEW' && meta.gbEffects) {
    const entries = Object.entries(meta.gbEffects as Record<string, string>);
    return (
      <ul className="mt-2 list-disc space-y-1 rounded bg-slate-50 p-3 pl-7 text-slate-700">
        {entries.map(([k, v]) => (
          <li key={k}>条款 {k}：{v}（页码/措辞请以官方 PDF 为准）</li>
        ))}
      </ul>
    );
  }
  if (meta.kind === 'GUIDE_OVERVIEW' && Array.isArray(meta.sections)) {
    return (
      <div className="mt-2 rounded bg-slate-50 p-3 text-slate-700">
        <p className="mb-1 font-medium">指南章节页码导航（官方 PDF 物理页码，封面为第 1 页）：</p>
        <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
          {(meta.sections as { id: string; first: number; last: number; label: string }[]).map((s) => (
            <span key={s.id}>[{s.id}] {s.label}（PDF p.{s.first}–{s.last}）</span>
          ))}
        </div>
        {typeof meta.localArchiveVerified === 'boolean' && (
          <p className="mt-2 text-slate-500">
            本地受控 PDF 原件状态：{meta.localArchiveVerified ? '当前运行环境已核验本地原件 SHA-256' : '当前运行环境未附本地 PDF 原件（不影响上方结构化参考条目与官方链接使用）'}
          </p>
        )}
      </div>
    );
  }
  return (
    <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-50 p-3 text-[11px] text-slate-700">
      {JSON.stringify(meta, null, 2)}
    </pre>
  );
}
