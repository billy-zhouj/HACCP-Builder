'use client';

import { useEffect, useState } from 'react';

type RuleItem = { id: string; clause: string; title: string; need: string[]; exception: string };
type SectionItem = {
  part: string;
  num: string;
  citation: string;
  subpartLabelZh: string;
  headingEn: string;
  headingZh: string;
  summaryZh: string;
  paragraphs: string[];
  rules: RuleItem[];
};
type PartMeta = {
  part: string;
  cfrTitle: string;
  titleZh: string;
  url: string;
  sha256: string;
  snapshotDates: string[];
  sectionCount: number;
  ruleCount: number;
};
type Payload = {
  knowledgeVersion: string;
  previewOnly: boolean;
  parts: PartMeta[];
  sectionTotal: number;
  sections: SectionItem[];
};

const TABS = [
  { key: '', label: '全部三部法规' },
  { key: '123', label: '21 CFR 123 水产品' },
  { key: '120', label: '21 CFR 120 果汁' },
  { key: '417', label: '9 CFR 417 肉禽' },
];

export default function CfrKnowledgeBrowser() {
  const [part, setPart] = useState('');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const qs = new URLSearchParams();
    if (part) qs.set('part', part);
    if (query) qs.set('q', query);
    qs.set('limit', '60');
    fetch(`/api/knowledge/haccp-regulations?${qs.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then((json: Payload) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {
        if (!cancelled) setError('法规知识库加载失败，请刷新重试。');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [part, query]);

  return (
    <section className="mt-4 rounded-lg border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">法规知识库速查：21 CFR 123、21 CFR 120、9 CFR 417</h2>
          <p className="mt-1 text-xs text-slate-600">
            条文英文正文取自官方 eCFR 时点快照（锁定 SHA-256），中文要点与标题为辅助摘译。法规原文供核对参考，不直接代表企业合规或违法结论。
          </p>
        </div>
        {data && (
          <span className="text-xs text-slate-500">
            共收录 36 个条款、{data.parts.reduce((n, p) => n + p.ruleCount, 0)} 项核查规则 · 版本 {data.knowledgeVersion}
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setPart(t.key)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
              part === t.key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(input.trim());
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="检索条款号或关键词（如 123.6、5-log、寄生虫、保质期、再评估）"
          className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
          maxLength={120}
        />
        <button type="submit" className="rounded-md bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700">
          检索
        </button>
        {query && (
          <button
            type="button"
            onClick={() => {
              setInput('');
              setQuery('');
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600"
          >
            清空
          </button>
        )}
      </form>

      {loading && <p className="mt-3 text-xs text-slate-500">正在加载法规知识…</p>}
      {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
      {data && !loading && (
        <p className="mt-3 text-xs text-slate-600">
          匹配 {data.sectionTotal} 个条款{data.sectionTotal > data.sections.length ? `（显示前 ${data.sections.length} 个）` : ''}：
        </p>
      )}
      {data && !loading && data.sections.length === 0 && <p className="mt-2 text-xs text-slate-500">未找到匹配条款，请更换关键词。</p>}

      <div className="mt-2 space-y-3">
        {data?.sections.map((s) => (
          <article key={s.citation} className="rounded-md border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {s.citation} {s.headingZh}
                {s.subpartLabelZh && <span className="ml-2 text-xs font-normal text-slate-500">[{s.subpartLabelZh}]</span>}
              </h3>
              <span className="text-xs text-slate-500">{s.headingEn}</span>
            </div>
            <p className="mt-2 rounded bg-amber-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-slate-700">
              <span className="font-medium text-amber-900">中文要点：</span>
              {s.summaryZh}
            </p>
            {s.rules.length > 0 && (
              <div className="mt-2 text-xs text-slate-600">
                <span className="font-medium">关联核对规则（{s.rules.length} 项）：</span>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {s.rules.map((r) => (
                    <li key={r.id}>
                      {r.clause} {r.title}（需核：{r.need.join('、')}）
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-medium text-brand-700 hover:underline">查看官方英文条文原文（{s.paragraphs.length} 段）</summary>
              <div className="mt-2 space-y-1.5 border-l-2 border-slate-200 pl-3 text-xs leading-relaxed text-slate-700">
                {s.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
            </details>
          </article>
        ))}
      </div>
      {data && (
        <p className="mt-3 text-xs text-slate-500">
          官方现行文本入口：
          {data.parts.map((p) => (
            <a key={p.part} href={p.url} target="_blank" rel="noopener noreferrer" className="ml-2 text-brand-700 underline">
              {p.cfrTitle}
            </a>
          ))}
        </p>
      )}
    </section>
  );
}
