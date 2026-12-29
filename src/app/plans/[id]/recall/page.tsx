"use client";

import { useEffect, useState } from "react";
import type { RecallContactData, MockRecallRecordData } from "@/types";
import { SUGGESTED_RECALL_ROLES } from "@/types";
import TemplateDocsEditor, { type GeneratedSop } from "@/components/TemplateDocsEditor";
import { SOP_TEMPLATES } from "@/domain/sop/sopTemplates";
import GuidancePanel from "@/components/GuidancePanel";

const AVAILABLE = SOP_TEMPLATES.filter((t) => t.category === "recall").map((t) => ({ key: t.key, title: t.title, category: t.category }));

export default function RecallPage({ params }: { params: { id: string } }) {
  const [contacts, setContacts] = useState<RecallContactData[]>([]);
  const [records, setRecords] = useState<MockRecallRecordData[]>([]);
  const [generated, setGenerated] = useState<GeneratedSop[]>([]);
  const [loading, setLoading] = useState(true);
  const [newRecord, setNewRecord] = useState({ performedAt: "", performedBy: "", percentTraced: "", resultsSummary: "" });

  async function load() {
    const plan = await fetch(`/api/plans/${params.id}?include=sops`).then((r) => r.json());
    setContacts(plan.recallContacts ?? []);
    setRecords(plan.mockRecallRecords ?? []);
    setGenerated((plan.sops ?? []).filter((s: GeneratedSop) => AVAILABLE.some((a) => a.key === s.templateKey)));
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, [params.id]);

  async function addContact() {
    await fetch(`/api/plans/${params.id}/recall-contacts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "召回协调员", name: "新联系人" }),
    });
    load();
  }

  async function updateContact(id: string, patch: Partial<RecallContactData>) {
    setContacts((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    await fetch(`/api/plans/${params.id}/recall-contacts/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  }

  async function removeContact(id: string) {
    await fetch(`/api/plans/${params.id}/recall-contacts/${id}`, { method: "DELETE" });
    load();
  }

  async function addRecord() {
    await fetch(`/api/plans/${params.id}/mock-recalls`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newRecord),
    });
    setNewRecord({ performedAt: "", performedBy: "", percentTraced: "", resultsSummary: "" });
    load();
  }

  async function removeRecord(id: string) {
    await fetch(`/api/plans/${params.id}/mock-recalls/${id}`, { method: "DELETE" });
    load();
  }

  async function generate(key: string) {
    await fetch(`/api/plans/${params.id}/sops`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ templateKey: key }),
    });
    load();
  }

  async function save(sopId: string, content: string) {
    await fetch(`/api/plans/${params.id}/sops/${sopId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    load();
  }

  async function remove(sopId: string) {
    await fetch(`/api/plans/${params.id}/sops/${sopId}`, { method: "DELETE" });
    load();
  }

  if (loading) return <p className="text-sm text-slate-500">加载中…</p>;

  const mostRecent = [...records].sort((a, b) => new Date(b.performedAt).getTime() - new Date(a.performedAt).getTime())[0];
  const overdue = !mostRecent || new Date(mostRecent.performedAt).getTime() < Date.now() - 365 * 24 * 60 * 60 * 1000;

  return (
    <div>
      <h1 className="text-2xl font-bold text-slate-900">召回计划</h1>
      <p className="mt-1 text-sm text-slate-600">
        指定召回团队、记录模拟召回，并生成书面召回计划文档。
      </p>

      {overdue && (
        <GuidancePanel title="模拟召回已逾期或缺失">
          国际良好实践（Codex/NACMCF）期望每年至少进行一次模拟召回以验证可追溯性。请在下方记录一次。
        </GuidancePanel>
      )}

      <h2 className="mt-6 text-sm font-semibold text-slate-800">召回团队</h2>
      <p className="text-xs text-slate-500 mb-2">建议角色：{SUGGESTED_RECALL_ROLES.join(" · ")}</p>
      <div className="space-y-3">
        {contacts.map((c) => (
          <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                defaultValue={c.role}
                onBlur={(e) => updateContact(c.id, { role: e.target.value })}
                placeholder="角色"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                defaultValue={c.name}
                onBlur={(e) => updateContact(c.id, { name: e.target.value })}
                placeholder="姓名"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                defaultValue={c.phone ?? ""}
                onBlur={(e) => updateContact(c.id, { phone: e.target.value })}
                placeholder="电话"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                defaultValue={c.email ?? ""}
                onBlur={(e) => updateContact(c.id, { email: e.target.value })}
                placeholder="邮箱"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button onClick={() => removeContact(c.id)} className="mt-3 text-xs font-medium text-red-600 hover:underline">
              删除
            </button>
          </div>
        ))}
        <button
          onClick={addContact}
          className="rounded-md border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100"
        >
          + 添加召回团队成员
        </button>
      </div>

      <h2 className="mt-8 text-sm font-semibold text-slate-800">模拟召回记录</h2>
      <div className="mt-2 space-y-2">
        {records.map((r) => (
          <div key={r.id} className="flex items-center justify-between rounded-md border border-slate-200 bg-white p-3 text-sm">
            <span>
              {new Date(r.performedAt).toLocaleDateString()} —— {r.performedBy ?? "—"}，追溯率 {r.percentTraced ?? "—"}。{" "}
              {r.resultsSummary}
            </span>
            <button onClick={() => removeRecord(r.id)} className="text-xs font-medium text-red-600 hover:underline">
              删除
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-4">
        <input
          type="date"
          value={newRecord.performedAt}
          onChange={(e) => setNewRecord((r) => ({ ...r, performedAt: e.target.value }))}
          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
        />
        <input
          value={newRecord.performedBy}
          onChange={(e) => setNewRecord((r) => ({ ...r, performedBy: e.target.value }))}
          placeholder="执行人"
          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
        />
        <input
          value={newRecord.percentTraced}
          onChange={(e) => setNewRecord((r) => ({ ...r, percentTraced: e.target.value }))}
          placeholder="追溯率 %"
          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
        />
        <input
          value={newRecord.resultsSummary}
          onChange={(e) => setNewRecord((r) => ({ ...r, resultsSummary: e.target.value }))}
          placeholder="结果摘要"
          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
        />
      </div>
      <button
        onClick={addRecord}
        className="mt-2 rounded-md border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100"
      >
        + 记录模拟召回
      </button>

      <h2 className="mt-8 text-sm font-semibold text-slate-800">召回计划文档（参考模板）</h2>
      <p className="mt-1 text-xs text-slate-600">
        此处召回计划正文模板与「11. 配套模板库」中的召回分组共用同一数据，仅供按生产实际审核修改后使用；单独下载 Word，不并入独立 HACCP 计划书正文。
        <a href={`/plans/${params.id}/templates`} className="ml-1 font-medium text-brand-700 underline">前往统一配套模板库 →</a>
      </p>
      <div className="mt-2">
        <TemplateDocsEditor
          available={AVAILABLE}
          generated={generated}
          onGenerate={generate}
          onSave={save}
          onDelete={remove}
          singleDownloadHref={(sop) => `/api/plans/${params.id}/export/templates?sopId=${sop.id}`}
        />
      </div>
    </div>
  );
}
