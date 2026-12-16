"use client";

import { useState } from "react";
import Link from "next/link";
import {
  fields,
  transcribe,
  limit,
  parsePlan,
  record,
  register,
  type Source,
  type Review,
} from "../../../lib/planImport";

const input = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm";
const action = "rounded-md bg-brand-700 px-4 py-2 text-sm text-white disabled:opacity-40";
const names = new Map(fields.map((f) => [f.key, f.label]));

export default function ImportPage() {
  const [files, setFiles] = useState<Source[]>([]);
  const [id, setId] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const source = files.find((f) => f.sha256 === id);
  const [history, setHistory] = useState<ReturnType<typeof record>[]>([]);
  async function load(file: File) {
    setBusy(true);
    setMessage("正在读取原件…");
    try {
      if (file.size > limit) throw Error("文件超过 10 MiB");
      const result = register(files, await parsePlan(file.name, new Uint8Array(await file.arrayBuffer())));
      setFiles(result.list);
      setId(result.active.sha256);
      setMessage(
        result.reused
          ? "内容相同，已返回原有核对记录。"
          : result.active.previous
            ? "同名异内容，已分开保留，请核对版次。"
            : "已读取，尚未确定文件身份及适用范围。",
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "读取失败，请检查格式和浏览器环境");
    } finally {
      setBusy(false);
    }
  }
  function download() {
    const data = { purpose: "本地原文核对草稿，非企业事实或批准件", files, history };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "HACCP-原文核对草稿.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-5 py-10 text-slate-800">
      <Link href="/dashboard" className="text-sm text-brand-700">
        ← 控制台
      </Link>
      <h1 className="text-2xl font-bold">已有计划 · 原文核对</h1>
      <p className="text-sm">
        仅在本页处理，不上传、不写入旧计划。离开前请导出草稿，文件含本批次原文，请妥善保管。仅核对文字，不作专业评价。
      </p>
      <section className="space-y-3 rounded-xl border border-brand-100 bg-brand-50 p-5">
        <label className="block text-sm font-semibold">
          选择原件（≤ 10 MiB） · DOCX / DOTX 读取正文和常规表格，PDF / DOC / XLSX 仅人工定位
          <input
            className="mt-3 block max-w-full"
            type="file"
            disabled={busy}
            accept=".docx,.dotx,.doc,.pdf,.xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
        </label>
        <p role="status" className="text-sm">
          {message}
        </p>
        {source && (
          <div className="flex flex-wrap items-center gap-3">
            <select
              disabled={busy}
              aria-label="切换原件"
              className="max-w-full rounded border p-2"
              value={id}
              onChange={(e) => setId(e.target.value)}
            >
              {files.map((f) => (
                <option value={f.sha256} key={f.sha256}>
                  {f.name} · {f.sha256.slice(0, 10)}
                </option>
              ))}
            </select>
            <button className={action} disabled={busy} onClick={download}>
              导出全部草稿（{files.length} 份）
            </button>
          </div>
        )}
      </section>
      {source && (
        <fieldset className="min-w-0 space-y-4" disabled={busy}>
          <Panel
            key={id}
            source={source}
            history={history.filter((h) => h.sha256 === id)}
            save={(review) => setHistory((old) => [...old, review])}
            update={(next) => setFiles((old) => old.map((x) => (x.sha256 === id ? next : x)))}
          />
        </fieldset>
      )}
    </main>
  );
}

function Panel({
  source,
  history,
  save,
  update,
}: {
  source: Source;
  history: ReturnType<typeof record>[];
  save: (r: ReturnType<typeof record>) => void;
  update: (s: Source) => void;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState(source.anchors.some((a) => a.field) ? "候选" : "全部");
  const [position, setPosition] = useState("");
  const [page, setPage] = useState(0);
  const [reviewer, setReviewer] = useState("");
  const [notice, setNotice] = useState("");
  const latest = new Map(history.map((r) => [r.at, r]));
  const matches = source.anchors.filter((a) => {
    const processed = latest.get(a.at);
    if (
      (view === "候选" && !a.field) ||
      (view === "隔离" && !a.hold) ||
      (view === "未处理候选" && (!a.field || processed)) ||
      (view === "待补证" && processed?.status !== "待补证")
    )
      return false;
    return [
      a.raw,
      a.heading,
      a.at,
      a.field,
      a.hold,
      names.get(a.field ?? ""),
      processed?.field,
      names.get(processed?.field ?? ""),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });
  const shown = matches.slice(page * 40, page * 40 + 40);
  const current = shown.find((a) => a.at === position) ?? shown[0];
  const row = current?.at.match(/^T\d+R\d+C/)?.[0];
  const entries = history.filter((h) => h.at === current?.at);
  return (
    <>
      <p className="break-all font-mono text-xs">
        SHA-256 · {source.sha256} · {source.parser}
      </p>
      {source.previous && (
        <p className="text-sm text-amber-800">同名上一份：{source.previous.slice(0, 12)}，不推断生效顺序。</p>
      )}
      <p className="text-sm">
        共 {source.anchors.length} 处定位 · {source.anchors.filter((a) => a.field).length} 个自动候选 · 已处理{" "}
        {latest.size} 处。T / R / C 表示表、行、起始列。图片、页眉及复杂版式请看原件。
      </p>
      {!!source.issues.length && (
        <details open className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <summary>解析提示（{source.issues.length}）· 不代表计划缺项</summary>
          {source.issues.map((s, i) => (
            <p key={i}>{s}</p>
          ))}
        </details>
      )}
      <form
        className="grid gap-2 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            data = new FormData(form);
          try {
            const { next, at } = transcribe(
              source,
              String(data.get("at")),
              String(data.get("raw")),
              String(data.get("by")),
            );
            update(next);
            form.reset();
            setView("全部");
            setQuery(at);
            setPage(0);
            setPosition(at);
            setNotice("已添加，仍需核对。");
          } catch (err) {
            setNotice(String(err));
          }
        }}
      >
        <input name="by" required aria-label="录入人" className={input} placeholder="录入人" />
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
        <button className={action}>补录原文位置</button>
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
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <select
              aria-label="筛选位置"
              className="rounded border p-1"
              value={view}
              onChange={(e) => {
                setView(e.target.value);
                setPage(0);
              }}
            >
              {["全部", "候选", "未处理候选", "隔离", "待补证"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>{" "}
            {matches.length} 处 · 第 {page + 1} 页
            <button className="disabled:opacity-30" disabled={!page} onClick={() => setPage(page - 1)}>
              上页
            </button>
            <button
              className="disabled:opacity-30"
              disabled={matches.length <= (page + 1) * 40}
              onClick={() => setPage(page + 1)}
            >
              下页
            </button>
          </div>
          <div className="max-h-[60vh] overflow-auto rounded-lg border" key={page + "-" + query + "-" + view}>
            {shown.map((a) => (
              <button
                type="button"
                key={a.at}
                onClick={() => {
                  setPosition(a.at);
                  setNotice("");
                }}
                className={
                  "block w-full border-b p-3 text-left text-sm " +
                  (a === current ? "bg-brand-100" : "hover:bg-slate-50")
                }
              >
                <span className="block truncate font-semibold">
                  {a.at} · {names.get(a.field ?? "") ?? "未映射"} ·{" "}
                  {latest.get(a.at)?.status ?? a.hold ?? "待核"}
                </span>
                <span className="block truncate">{a.raw || "空白"}</span>
              </button>
            ))}
            {!shown.length && <p className="p-4">无匹配位置，可调整筛选或人工补录。</p>}
          </div>
        </section>
        {current && (
          <form
            key={current.at}
            className="min-w-0 space-y-3 rounded-xl border bg-white p-5 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              try {
                const item = record(source, {
                  at: current.at,
                  field: String(data.get("field")),
                  reviewer,
                  reason: String(data.get("reason")),
                  status: String(data.get("status")) as Review["status"],
                });
                save(item);
                setNotice(`${current.at} · ${item.status}，已追加至本页草稿。`);
              } catch (err) {
                setNotice(String(err));
              }
            }}
          >
            <h2 className="break-all font-semibold">
              {current.at} · {current.heading || "无表头"}
            </h2>
            <div className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-3">
              {current.raw || "空白"}
            </div>
            {current.transcription && (
              <p>
                人工转录：{current.transcription.by} · {new Date(current.transcription.time).toLocaleString()}
              </p>
            )}
            {row && (
              <details>
                <summary>查看同一行的文字</summary>
                {source.anchors
                  .filter((x) => x.at.startsWith(row))
                  .map((x) => (
                    <p key={x.at} className="break-words border-b py-1">
                      {x.at} · {x.raw}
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
                {fields.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label} · {f.key}
                  </option>
                ))}
              </select>
            </label>
            <input
              className={input}
              required
              aria-label="核对人"
              placeholder="核对人"
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
            />
            <textarea
              className={input}
              required
              aria-label="核对理由"
              placeholder="核对理由、适用范围或待补证据"
              name="reason"
            />
            <select name="status" aria-label="核对结果" required defaultValue="" className={input}>
              <option value="">选择核对结果</option>
              <option disabled={!!current.hold}>核对一致</option>
              <option>排除</option>
              <option>待补证</option>
            </select>
            <button className={action}>追加核对记录</button>
            {entries.map((h, i) => (
              <p key={i} className="break-words border-t pt-2">
                {h.reviewer} · {h.status} · {h.field} · {new Date(h.time).toLocaleString()}
                <br />
                {h.reason}
              </p>
            ))}
          </form>
        )}
      </div>
    </>
  );
}
