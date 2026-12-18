// Central SEO constants. Set NEXT_PUBLIC_SITE_URL in your environment once
// deployed (e.g. https://haccp-builder.onrender.com) — every piece of
// metadata, the sitemap, robots.txt, and the JSON-LD structured data below
// all derive from this single value.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://haccp-builder.onrender.com").replace(/\/$/, "");

export const SITE_NAME = "HACCP-Builder";

export const SITE_TITLE = "HACCP-Builder｜食品安全管理体系专业评价与持续改进平台";

export const SITE_DESCRIPTION =
  "面向已有 HACCP 计划的食品企业：导入存量资料，按原文核对事实，处理字段冲突与同名工序配对，保留核对记录、计划修订与组织授权边界；专业体检、复评与改进按核准规则分阶段开放。";

export const SITE_KEYWORDS = [
  "HACCP",
  "HACCP-Builder",
  "食品安全管理体系",
  "HACCP 计划评价",
  "存量 HACCP 计划",
  "HACCP 复审",
  "HACCP 持续改进",
  "原文核对",
  "危害分析",
  "关键控制点",
  "CCP 判定",
  "Codex Alimentarius",
  "NACMCF",
  "食品安全计划",
  "过敏原控制",
  "食品召回计划",
];
