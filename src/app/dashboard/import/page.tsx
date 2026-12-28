"use client";

import { useEffect, useMemo, useState } from "react";
import {importAdvice} from '@/modules/imports/importAdvice';
import Link from "next/link";
import ControlPanel from '@/app/dashboard/import/ControlPanel';
import { fields, limit, parsePlan, type Source } from "@/lib/planImport";

const input = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const action = "rounded-md bg-brand-700 px-4 py-2 text-sm text-white disabled:opacity-40";
const names = new Map(fields.map((f) => [f.key, f.label]));
const batchStatus: Record<string, string> = {
  PARSED: "已解析",
  PARTIAL: "部分解析",
  FAILED: "解析失败",
};

type PlanOption = {
  id: string;
  name: string;
  organization: { id: string; name: string } | null;
  site: { id: string; name: string } | null;
};
type SourceFileInfo = {
  id: string;
  name: string;
  sha256: string;
  parser: string;
  template: boolean;
  example: boolean;
  previousId: string | null;
  uploadedById: string;
  createdAt: string;
};
type AnchorRow = {
  id: string;
  at: string;
  raw: string;
  heading: string;
  field: string | null;
  hold: string | null;
  position: number;
  transcriptionBy: string | null;
  transcriptionAt: string | null;
  createdAt: string;
};
type ReviewRow = {
  id: string;
  at: string;
  field: string;
  reason: string;
  status: "核对一致" | "排除" | "待补证";
  reviewerName: string;
  raw: string;
  heading: string;
  hold: string | null;
  sha256: string;
  parser: string;
  transcriptionBy: string | null;
  transcriptionAt: string | null;
  time: string;
};
type BatchSummary = {
  id: string;
  planId: string;
  status: string;
  parser: string;
  issues: string[];
  createdAt: string;
  sourceFile: SourceFileInfo;
  _count: { anchors: number; reviews: number };
};
type BatchDetail = {
  id: string;
  planId: string;
  status: string;
  parser: string;
  issues: string[];
  createdAt: string;
  sourceFile: SourceFileInfo;
  anchors: AnchorRow[];
  reviews: ReviewRow[];
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `请求失败（${response.status}）`;
    throw new Error(detail);
  }
  return data as T;
}

function postJson<T>(url: string, body: unknown) {
  return api<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function convertLegacyDoc(planId: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const response = await fetch(`/api/plans/${planId}/convert-doc`, {
    method: "POST",
    body: form,
  });
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const detail =
      data && typeof data === "object" && "error" in data
        ? String((data as { error: unknown }).error)
        : `转换失败（${response.status}）`;
    throw new Error(detail);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function sha256Hex(bytes: Uint8Array) {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const hash = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "操作失败";
}

function dateText(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString() : "";
}

export default function ImportPage() {
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [planId, setPlanId] = useState("");
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [batchId, setBatchId] = useState("");
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("正在加载计划…");

  useEffect(() => {
    let cancelled = false;
    api<PlanOption[]>("/api/plans")
      .then((list) => {
        if (cancelled) return;
        setPlans(
          list.map(({ id, name, organization, site }) => ({ id, name, organization, site })),
        );
        setPlanId(list[0]?.id ?? "");
        setMessage(list.length ? "" : "您还没有任何计划，请先新建计划。");
      })
      .catch((error) => {
        if (!cancelled) setMessage(errorText(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!planId) {
      setBatches([]);
      setBatchId("");
      setBatch(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setMessage("正在加载解析批次…");
    (async () => {
      try {
        const list = await api<BatchSummary[]>(`/api/plans/${planId}/imports`);
        if (cancelled) return;
        setBatches(list);
        const nextId = list[0]?.id ?? "";
        setBatchId(nextId);
        if (nextId) {
          const detail = await api<BatchDetail>(`/api/plans/${planId}/imports/${nextId}`);
          if (cancelled) return;
          setBatch(detail);
          setMessage("");
        } else {
          setBatch(null);
          setMessage("该计划尚无导入批次。选择原件开始导入。");
        }
      } catch (error) {
        if (!cancelled) {
          setBatches([]);
          setBatchId("");
          setBatch(null);
          setMessage(errorText(error));
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [planId]);

  async function reloadBatch() {
    if (!planId || !batchId) return;
    const [detail, list] = await Promise.all([
      api<BatchDetail>(`/api/plans/${planId}/imports/${batchId}`),
      api<BatchSummary[]>(`/api/plans/${planId}/imports`),
    ]);
    setBatch(detail);
    setBatches(list);
  }

  async function selectBatch(nextId: string) {
    if (!planId || !nextId) return;
    setBusy(true);
    setBatchId(nextId);
    setMessage("正在加载批次…");
    try {
      const detail = await api<BatchDetail>(`/api/plans/${planId}/imports/${nextId}`);
      setBatch(detail);
      setMessage("");
    } catch (error) {
      setBatch(null);
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (!planId) {
      setMessage("请先选择计划。");
      return;
    }
    setBusy(true);
    setMessage("正在本机解析原件…");
    try {
      if (file.size > limit) throw new Error("文件超过 10 MiB");
      const legacyDoc = file.name.toLowerCase().endsWith(".doc");
      const originalBytes = new Uint8Array(await file.arrayBuffer());
      let parsed: Source;
      if (legacyDoc) {
        setMessage("正在服务端转换旧版 DOC…");
        const converted = await convertLegacyDoc(planId, file);
        parsed = await parsePlan(file.name.replace(/\.doc$/i, ".docx"), converted);
        parsed.name = file.name;
        parsed.sha256 = await sha256Hex(originalBytes);
        parsed.parser = "m1-word-2+doc-convert";
        parsed.issues = [
          ...parsed.issues,
          "旧版 DOC 已由服务端转换后解析；旧计划批次未保存转换件明细，请对照原件复核。",
        ];
      } else if (/\.(pdf|xlsx)$/i.test(file.name)) {
        setMessage('正在服务端定位原文…');
        const form=new FormData();
        form.append('file',file);
        parsed=await api<Source>(`/api/plans/${planId}/imports/parse`,{method:'POST',body:form});
        if(parsed.sha256!==await sha256Hex(originalBytes))throw Error('原件摘要不一致，请重新选择文件');
      } else {
        parsed = await parsePlan(file.name, originalBytes);
      }
      setMessage("正在保存解析批次…");
      const result = await postJson<{ reused: boolean; batch: BatchDetail }>(
        `/api/plans/${planId}/imports`,
        {
          file: {
            name: parsed.name,
            sha256: parsed.sha256,
            parser: parsed.parser,
            template: parsed.template,
            example: parsed.example,
          },
          issues: parsed.issues,
          anchors: parsed.anchors.map((anchor) => ({
            at: anchor.at,
            raw: anchor.raw,
            heading: anchor.heading,
            field: anchor.field ?? null,
            hold: anchor.hold ?? null,
          })),
        },
      );
      const list = await api<BatchSummary[]>(`/api/plans/${planId}/imports`);
      setBatches(list);
      setBatchId(result.batch.id);
      setBatch(result.batch);
      setMessage(
        result.reused
          ? "相同解析结果已存在，已返回原批次及已有核对记录。"
          : legacyDoc
            ? "旧版 DOC 已转换并保存为解析批次，请对照原件逐项核对。"
            : parsed.template
              ? "已保存为模板批次，仅供原文核对。"
              : parsed.example
                ? "已保存为示例或模板批次，仅供原文核对。"
                : "已保存为新解析批次，请逐项核对。",
      );
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  function changePlan(nextId: string) {
    setPlanId(nextId);
    setBatches([]);
    setBatchId("");
    setBatch(null);
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-5 py-10 text-slate-800">
      <Link href="/dashboard" className="text-sm text-brand-700">
        ← 控制台
      </Link>
      <h1 className="text-2xl font-bold">已有计划 · 原文核对</h1>
      <p className="text-sm">
        选择归属计划后导入。DOCX / DOTX 在本机解析；DOC、PDF、XLSX 将发送至服务端转换或解析。本入口保存摘要、原文定位和核对记录，不保存原件。自动初审仅提供修订建议，不改写原计划。
      </p>
      <section className="space-y-3 rounded-xl border border-brand-100 bg-brand-50 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm font-semibold">
            归属计划
            <select
              aria-label="归属计划"
              className="mt-2 block w-full max-w-md rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={planId}
              disabled={busy || !plans.length}
              onChange={(event) => changePlan(event.target.value)}
            >
              {!plans.length && <option value="">暂无计划</option>}
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.organization
                    ? `${plan.organization.name}${plan.site ? ` / ${plan.site.name}` : ""} · ${plan.name}`
                    : `个人计划 · ${plan.name}`}
                </option>
              ))}
            </select>
          </label>
          {!plans.length && !busy && (
            <Link href="/plans/new" className="text-sm text-brand-700 underline">
              新建计划
            </Link>
          )}
        </div>
        {planId && (
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="切换解析批次"
              className="max-w-full rounded-md border border-slate-300 bg-white p-2 text-sm"
              value={batchId}
              disabled={busy || !batches.length}
              onChange={(event) => void selectBatch(event.target.value)}
            >
              {!batches.length && <option value="">尚无批次</option>}
              {batches.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.sourceFile.name} · {batchStatus[item.status] ?? item.status} · {dateText(item.createdAt)}
                </option>
              ))}
            </select>
            {batch && (
              <span className="text-xs text-slate-500">
                {batch.sourceFile.name} · {batch.anchors.length} 处定位 · {batch.reviews.length} 条核对记录
              </span>
            )}
          </div>
        )}
        <label className="block text-sm font-semibold">
          选择原件（≤ 10 MiB） · DOCX / DOTX / DOC / PDF / XLSX，扫描页可能需要人工补录
          <input
            className="mt-3 block max-w-full"
            type="file"
            disabled={busy || !planId}
            accept=".docx,.dotx,.doc,.pdf,.xlsx"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
        <p role="status" className="text-sm">
          {message}
        </p>
      </section>
      {batch && (
        <fieldset className="min-w-0 space-y-4" disabled={busy}>
          <Panel key={batch.id} planId={planId} batch={batch} onRefresh={reloadBatch} />
        </fieldset>
      )}
    </main>
  );
}

function Panel({
  planId,
  batch,
  onRefresh,
}: {
  planId: string;
  batch: BatchDetail;
  onRefresh: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState(batch.anchors.some((anchor) => anchor.field) ? "候选" : "全部");
  const [position, setPosition] = useState("");
  const [page, setPage] = useState(0);
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  const reviewResult=useMemo(()=>importAdvice(batch),[batch]);
  const latest = new Map<string, ReviewRow>();
  for (const review of batch.reviews) {
    if (!latest.has(review.at)) latest.set(review.at, review);
  }
  const matches = batch.anchors.filter((anchor) => {
    const processed = latest.get(anchor.at);
    if (
      (view === "候选" && !anchor.field) ||
      (view === "隔离" && !anchor.hold) ||
      (view === "未处理候选" && (!anchor.field || processed)) ||
      (view === "待补证" && processed?.status !== "待补证")
    )
      return false;
    return [
      anchor.raw,
      anchor.heading,
      anchor.at,
      anchor.field,
      anchor.hold,
      names.get(anchor.field ?? ""),
      processed?.field,
      names.get(processed?.field ?? ""),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });
  const shown = matches.slice(page * 40, page * 40 + 40);
  const current = shown.find((anchor) => anchor.at === position) ?? shown[0];
  const row = current?.at.match(/^T\d+R\d+C/)?.[0];
  const entries = batch.reviews.filter((review) => review.at === current?.at);
  const blocked =
    !!current?.hold || batch.sourceFile.template || batch.sourceFile.example;

  return (
    <>
      <p className="break-all font-mono text-xs">
        SHA-256 · {batch.sourceFile.sha256} · {batch.parser} · 批次状态：
        {batchStatus[batch.status] ?? batch.status}
      </p>
      {batch.sourceFile.previousId && (
        <p className="text-sm text-amber-800">
          同名上一版本：{batch.sourceFile.previousId.slice(0, 12)}，不推断生效顺序。
        </p>
      )}
      <p className="text-sm">
        共 {batch.anchors.length} 处定位 · {batch.anchors.filter((anchor) => anchor.field).length}{" "}
        个自动候选 · 已处理 {latest.size} 处。T / R / C 表示表、行、起始列。图片、页眉及复杂版式请看原件。
      </p>
      <section className="my-4 rounded-lg border bg-white p-4">
        <h3 className="font-semibold">专业初审 · {reviewResult.findings.length} 条提示</h3>
        <p className="text-sm">{reviewResult.coverage} 字段或关联检查涉及 {reviewResult.reviewed} 个目标位置。主题提醒不计入专项检查。</p>
        <div className="my-2 flex flex-wrap gap-2 text-sm">{reviewResult.summary.map(({label,count})=><span className="rounded border bg-white px-2 py-1 text-slate-800" key={label}>{label} · {count}</span>)}</div>
        <p className="text-xs text-slate-600">按原文位置去重。待核实需补充依据或核实列位；暂缓包括空白、遮蔽、示例及解析不确定项，均不推定为缺项。建议由企业自主采纳。</p>
        <ul className="max-h-80 overflow-auto divide-y">{reviewResult.findings.map((f,i)=><li className="py-2 text-sm" key={i}>
          <button type="button" className="font-semibold text-brand-700 underline" onClick={()=>{setQuery('');setView('全部');setPage(Math.floor(f.index/40));setPosition(f.at);}}>{f.kind} · {f.at}</button>
          <p className="break-all text-slate-500">{f.raw.slice(0,140)}{f.raw.length>140?'…':''}</p>
          {f.related && <button type="button" className="block break-all text-left text-brand-700 underline" onClick={()=>{const ref=f.related!;setQuery('');setView('全部');setPage(Math.floor(ref.index/40));setPosition(ref.at);}}>对照原文 · {f.related.at} · {f.related.raw.slice(0,100)}</button>}
          {f.message}
        </li>)}</ul>
      </section>
      {!!batch.issues.length && (
        <details open className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <summary>解析提示（{batch.issues.length}）· 不代表计划缺项</summary>
          {batch.issues.map((issue, index) => (
            <p key={index}>{issue}</p>
          ))}
        </details>
      )}
      <form
        className="grid gap-2 sm:grid-cols-3"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const at = String(data.get("at")).trim();
          setPending(true);
          setNotice("正在保存补录…");
          try {
            await postJson(`/api/plans/${planId}/imports/${batch.id}/anchors`, {
              at,
              raw: String(data.get("raw")),
            });
            form.reset();
            await onRefresh();
            setView("全部");
            setQuery(at);
            setPage(0);
            setPosition(at);
            setNotice("已保存补录，仍需核对。");
          } catch (error) {
            setNotice(errorText(error));
          } finally {
            setPending(false);
          }
        }}
      >
        <input
          name="at"
          required
          aria-label="补录位置"
          className={input}
          placeholder="补录位置，如第 3 页表 2 第 4 行"
        />
        <textarea
          name="raw"
          rows={1}
          required
          aria-label="补录原文"
          className={input}
          placeholder="逐字转录原文"
        />
        <button className={action} disabled={pending}>
          保存补录
        </button>
        <p className="text-xs text-slate-500 sm:col-span-3">录入人由当前登录账号记录，服务端保存时间。</p>
      </form>
      <p role="status" className="text-sm text-brand-700">
        {notice}
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        <section className="min-w-0 space-y-3">
          <input
            className={input}
            aria-label="搜索原文"
            placeholder="搜索位置、表头、字段或原文"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <select
              aria-label="筛选位置"
              className="rounded border p-1"
              value={view}
              onChange={(event) => {
                setView(event.target.value);
                setPage(0);
              }}
            >
              {["全部", "候选", "未处理候选", "隔离", "待补证"].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>{" "}
            {matches.length} 处 · 第 {page + 1} 页
            <button className="disabled:opacity-30" disabled={!page || pending} onClick={() => setPage(page - 1)}>
              上页
            </button>
            <button
              className="disabled:opacity-30"
              disabled={pending || matches.length <= (page + 1) * 40}
              onClick={() => setPage(page + 1)}
            >
              下页
            </button>
          </div>
          <div className="max-h-[60vh] overflow-auto rounded-lg border" key={page + "-" + query + "-" + view}>
            {shown.map((anchor) => (
              <button
                type="button"
                key={anchor.at}
                onClick={() => {
                  setPosition(anchor.at);
                  setNotice("");
                }}
                className={
                  "block w-full border-b p-3 text-left text-sm " +
                  (anchor === current ? "bg-brand-100" : "hover:bg-slate-50")
                }
              >
                <span className="block truncate font-semibold">
                  {anchor.at} · {reviewResult.statuses[batch.anchors.indexOf(anchor)]} · {names.get(anchor.field ?? "") ?? "未映射"} ·{" "}
                  {latest.get(anchor.at)?.status ?? anchor.hold ?? "待核"}
                </span>
                <span className="block truncate">{anchor.raw || "空白"}</span>
              </button>
            ))}
            {!shown.length && <p className="p-4">无匹配位置，可调整筛选或人工补录。</p>}
          </div>
        </section>
        {current && (
          <form
            key={current.at}
            className="min-w-0 space-y-3 rounded-xl border bg-white p-5 text-sm"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              setPending(true);
              setNotice("正在保存核对记录…");
              try {
                const item = await postJson<ReviewRow>(
                  `/api/plans/${planId}/imports/${batch.id}/reviews`,
                  {
                    at: current.at,
                    field: String(data.get("field")),
                    reason: String(data.get("reason")),
                    status: String(data.get("status")),
                  },
                );
                form.reset();
                await onRefresh();
                setNotice(`${current.at} · ${item.status}，核对记录已保存。`);
              } catch (error) {
                setNotice(errorText(error));
              } finally {
                setPending(false);
              }
            }}
          >
            <h2 className="break-all font-semibold">
              {current.at} · {current.heading || "无表头"} · {reviewResult.statuses[batch.anchors.indexOf(current)]} {reviewResult.excluded.get(batch.anchors.indexOf(current))}
            </h2>
            <div className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3">
              {current.raw || "空白"}
            </div>
            {row && <ControlPanel cells={batch.anchors.filter(a=>a.at.startsWith(row))} blocked={!!current.hold || batch.sourceFile.template || batch.sourceFile.example} />}
            {current.transcriptionBy && (
              <p>
                人工转录：{current.transcriptionBy} · {dateText(current.transcriptionAt)}
              </p>
            )}
            {row && (
              <details>
                <summary>查看同一行的文字</summary>
                {batch.anchors
                  .filter((anchor) => anchor.at.startsWith(row))
                  .map((anchor) => (
                    <p key={anchor.at} className="break-words border-b py-1">
                      {anchor.at} · {anchor.raw}
                    </p>
                  ))}
              </details>
            )}
            {current.hold && <p className="text-amber-800">{current.hold} · 仅可排除或待补证</p>}
            <label className="block">
              对应字段
              <select
                className={input}
                name="field"
                required
                defaultValue={latest.get(current.at)?.field ?? current.field ?? ""}
              >
                <option value="">选择字典字段</option>
                {fields.map((field) => (
                  <option key={field.key} value={field.key}>
                    {field.label} · {field.key}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-slate-500">核对人由当前登录账号记录，服务端保存时间。</p>
            <textarea
              className={input}
              required
              aria-label="核对理由"
              placeholder="核对理由、适用范围或待补证据"
              name="reason"
            />
            <select name="status" aria-label="核对结果" required defaultValue="" className={input}>
              <option value="">选择核对结果</option>
              <option disabled={blocked}>核对一致</option>
              <option>排除</option>
              <option>待补证</option>
            </select>
            <button className={action} disabled={pending}>
              追加核对记录
            </button>
            {entries.map((review) => (
              <p key={review.id} className="break-words border-t pt-2">
                {review.reviewerName} · {review.status} · {names.get(review.field) ?? review.field} ·{" "}
                {dateText(review.time)}
                <br />
                {review.reason}
              </p>
            ))}
          </form>
        )}
      </div>
    </>
  );
}
