/**
 * 导出模块共享入口：Markdown → Word blocks 解析器与编号配置类型。
 *
 * 解析器实现保留在 `./legacyDocx`（`buildPlanDocx` 同款，保证 r1-plan / r2-use 导出回环字节级一致），
 * 独立 13 章计划书（`./planDocx`）与配套模板汇编（`./supportDocx`）统一从这里引用。
 *
 * 使用约束（勿破坏 docx 契约）：
 * - 页边距字段为单数 `margin`（不是 `margins`）；
 * - 横向 A4 尺寸：`{ width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE }`；
 * - `Paragraph` 不要同时传 `text` 和 `children`（会触发 docx 运行时异常）；
 * - 列表计数器每次导出新建 `{ next: 1 }`，禁止模块级共享可变计数器。
 */
export { markdownToBlocks, parseMarkdown } from "./legacyDocx";
export type {
  ListCounter,
  MdBlock,
  MdNumberingConfig,
  MarkdownBlocks,
} from "./legacyDocx";
