"use client";

import { ALLERGEN_CHECKLIST, type AllergenListItem } from "@/domain/hazard/allergenLibrary";

/**
 * 致敏物质勾选清单。
 *
 * 清单按法定性分两组显示，而不是平铺成一个"过敏原清单"：
 *  - 第一组：GB 7718-2025 八类，2027-03-16 起在中国境内**强制标示**；
 *  - 第二组：八类以外（芝麻、亚硫酸盐等），中国境内**自愿**，但出口 Codex / 美国
 *    市场时可能需要——分开展示可以避免企业误以为芝麻在中国也必须强制标。
 *
 * 点击仍只是把文本追加进 allergenType 自由文本字段：企业可能需要描述清单之外的
 * 具体品种（如某一种坚果），不能被清单锁死。
 */
export default function AllergenChecklist({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const selected = new Set(
    value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );

  function toggle(label: string) {
    const next = new Set(selected);
    if (next.has(label)) next.delete(label);
    else next.add(label);
    onChange(Array.from(next).join(", "));
  }

  const mandatory = ALLERGEN_CHECKLIST.filter((a) => a.gb7718Mandatory);
  const other = ALLERGEN_CHECKLIST.filter((a) => !a.gb7718Mandatory);

  function Chip({ a }: { a: AllergenListItem }) {
    const on = selected.has(a.label);
    return (
      <button
        type="button"
        title={[a.note, a.examples ? `举例：${a.examples}` : null].filter(Boolean).join("\n")}
        onClick={() => toggle(a.label)}
        className={`rounded-full border px-2.5 py-1 text-xs ${
          on
            ? "border-brand-600 bg-brand-600 text-white"
            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
        }`}
      >
        {a.label}
      </button>
    );
  }

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <p className="mb-2 text-xs font-semibold text-slate-600">
        致敏物质（点击添加/移除——自由文本字段，清单外内容也可手动输入）
      </p>

      <p className="mb-1 text-[11px] font-medium text-slate-500">
        GB 7718-2025 八类 · 中国境内强制标示（2027-03-16 实施）
      </p>
      <div className="flex flex-wrap gap-1.5">
        {mandatory.map((a) => (
          <Chip key={a.key} a={a} />
        ))}
      </div>

      <p className="mt-3 mb-1 text-[11px] font-medium text-slate-500">
        八类以外 · 中国境内自愿标示，出口前须按目标市场核对
      </p>
      <div className="flex flex-wrap gap-1.5">
        {other.map((a) => (
          <Chip key={a.key} a={a} />
        ))}
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        提示：经深度加工、已去除致敏蛋白的配料（如精炼植物油、磷脂、淀粉、葡萄糖浆）
        可免于致敏物质标示，但豁免认定须逐案留证。
      </p>
    </div>
  );
}
