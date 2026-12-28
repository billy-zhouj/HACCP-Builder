import fs from 'node:fs';
import path from 'node:path';
import { ARCHETYPES, ARCHETYPE_DIM, ARCHETYPE_MODEL, ARCHETYPE_POOLING, type ArchetypeDef } from '@/domain/hazard/semanticArchetypes';
import type { StepOverride } from '@/domain/hazard/stepSemantics';
import precomputed from '@/modules/embedding/data/stepArchetypeEmbeddings.json';

// Local offline sentence-embedding engine for process-step understanding.
// - Inference runs in-process via ONNX (CPU); step text never leaves the server.
// - Prototype vectors are precomputed offline (scripts/build-archetype-embeddings.mjs)
//   and quantized to Int16 base64 in JSON for fast deterministic startup.
// - Vector similarity decides the operation mechanism; a small linguistic safety
//   gate only VETOES known embedding blind spots (negation, explicit compound
//   listing, narrative text) and never produces candidates by keyword matching.

export const MIN_SEMANTIC_SCORE = 0.50;
export const MIN_SEMANTIC_MARGIN = 0.018;

export type ArchetypeScore = { id: string; score: number };

type DecodedVector = { archetype: ArchetypeDef; vector: Float32Array };

let decodedCache: DecodedVector[][] | null = null;

function decodeArchetypeVectors(): DecodedVector[][] {
  if (decodedCache) return decodedCache;
  if (precomputed.model !== ARCHETYPE_MODEL || precomputed.dim !== ARCHETYPE_DIM) {
    throw new Error('预计算原型向量与当前语义模型配置不一致，请重新运行 npm run model:archetypes');
  }
  const groups: DecodedVector[][] = [];
  for (const arch of ARCHETYPES) {
    const b64List = (precomputed.archetypes as Record<string, string[]>)[arch.id];
    if (!b64List?.length) throw new Error(`缺少机理原型向量：${arch.id}`);
    const vectors = b64List.map((b64) => {
      const buf = Buffer.from(b64, 'base64');
      const i16 = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2);
      const f32 = new Float32Array(ARCHETYPE_DIM);
      let norm = 0;
      for (let i = 0; i < ARCHETYPE_DIM; i++) {
        f32[i] = i16[i] / precomputed.scale;
        norm += f32[i] * f32[i];
      }
      norm = Math.sqrt(norm) || 1;
      for (let i = 0; i < ARCHETYPE_DIM; i++) f32[i] /= norm;
      return f32;
    });
    groups.push(vectors.map((vector) => ({ archetype: arch, vector })));
  }
  decodedCache = groups;
  return groups;
}

// Pure cosine score per archetype: max similarity over that archetype's prototypes.
export function scoreEmbedding(vector: number[] | Float32Array): ArchetypeScore[] {
  const groups = decodeArchetypeVectors();
  const scores: ArchetypeScore[] = groups.map((vectors) => {
    const arch = vectors[0].archetype;
    let best = -1;
    for (const { vector: pv } of vectors) {
      let s = 0;
      for (let i = 0; i < ARCHETYPE_DIM; i++) s += vector[i] * pv[i];
      if (s > best) best = s;
    }
    return { id: arch.id, score: best };
  });
  scores.sort((a, b) => b.score - a.score);
  return scores;
}

const CCP_SUFFIX = /\s*\(?CCP[- ]?\d+[A-Z]?\)?$/i;

export type GuardResult = { ok: true } | { ok: false; kind: 'negation' | 'compound' | 'narrative'; message: string };

// Veto-only linguistic guard. Known sentence-embedding blind spots: embeddings
// treat "未杀菌" as almost identical to "杀菌", and merge coordinate phrases.
// Action-predicate stems used ONLY to count how many distinct operations a label
// names (longest-first so 碎切/切割 are not double-counted with 切). This never
// selects hazard candidates; it only distinguishes multi-object single-action
// labels ("原料、包材验收" -> one action) from true multi-step compounds.
const ACTION_STEMS =
  '验收|接收|收货|冷却|降温|摊凉|杀菌|灭菌|干燥|烘干|脱水|包装|分装|灌装|充填|封箱|装箱|清洗|漂洗|冲洗|消毒|切割|切碎|碎切|切片|切丝|切丁|切分|粉碎|研磨|碾磨|磨粉|筛分|过筛|分选|风选|色选|挑选|去杂|储存|贮存|存放|冷藏|冷冻|速冻|加热|蒸煮|焙烤|烘烤|热处理|混合|搅拌|调配|称量|称重|贴标|解冻|发酵|腌制|金属检测|金检|检测';
const ACTION_RE = new RegExp(ACTION_STEMS, 'g');

export function checkSemanticGuard(raw: string): GuardResult {
  const s = raw.normalize('NFKC').replace(/\s+/g, '').replace(CCP_SUFFIX, '');
  if (!s || s.length > 32 || /[，。；：！？,.;:!?]/.test(s)) {
    return {
      ok: false,
      kind: 'narrative',
      message: `工序「${raw}」更像完整叙述句或标签文字，而非简明工序名称，未自动匹配危害候选；请提炼本步的核心动作名称（如「热风干燥」「金属检测」），或补充作业说明后人工辨识。`,
    };
  }
  if (/^(?:不|未|无需|禁止)|(?:失败|作废|取消|未执行|无效)$|(?:不予|停止)(?:杀菌|灭菌|包装|冷却|干燥|检测)/.test(s)) {
    return {
      ok: false,
      kind: 'negation',
      message: `工序「${raw}」含否定、未执行或失效表述，不按对应正常操作生成候选；请确认现场实际执行的作业内容后重新填写工序名称。`,
    };
  }
  const distinctActions = new Set(s.match(ACTION_RE) ?? []);
  // Adjacent Chinese operation compounds without connectors (干燥脱水, 冷冻贮存,
  // 研磨粉碎) are single composite steps; only flag multi-operation labels that
  // explicitly connect actions (杀菌、冷却 / 包装/分装 / 包装后冷藏).
  if (distinctActions.size >= 2 && /[、/／;；]|及|后/.test(s)) {
    return {
      ok: false,
      kind: 'compound',
      message: `工序「${raw}」包含多个并列或先后作业动作（如${[...distinctActions].join('、')}），未硬套单一模板；建议拆分为独立工序分别识别，或仅保留本步最主要的核心作业名称并补充温湿度等参数。`,
    };
  }
  return { ok: true };
}

// Pure decision from vector similarity scores -> per-step override for the engine.
export function decideStepFromScores(raw: string, scores: ArchetypeScore[]): StepOverride {
  const archById = new Map(ARCHETYPES.map((a) => [a.id, a]));
  const top = scores[0];
  const second = scores[1];
  const topArch = archById.get(top.id)!;

  if (top.score < MIN_SEMANTIC_SCORE) {
    return {
      suppressUnmatchedHint: true,
      questions: [
        `本地语义模型未找到置信度足够的操作机理原型（最高相似度 ${top.score.toFixed(2)}）；请补充本步关键动作、处理介质或温度条件（例如“热风干燥”“蒸汽杀菌”），或由食品安全小组按现场作业辨识。`,
      ],
    };
  }

  if (second && second.score >= MIN_SEMANTIC_SCORE && top.score - second.score < MIN_SEMANTIC_MARGIN) {
    const secondArch = archById.get(second.id)!;
    return {
      suppressUnmatchedHint: true,
      questions: [
        `工序「${raw}」在语义上介于两种机理之间：「${topArch.hintLabel}」（相似度 ${top.score.toFixed(2)}）与「${secondArch.hintLabel}」（相似度 ${second.score.toFixed(2)}），为避免误套模板暂不生成自动候选；请核实本步主要作业目的、介质与参数。`,
      ],
    };
  }

  const simText = top.score.toFixed(2);
  if (topArch.questionsOnly || !topArch.name) {
    return {
      suppressUnmatchedHint: true,
      questions: [...topArch.questions],
    };
  }

  return {
    sem: {
      name: topArch.name,
      label: topArch.label,
      extra: topArch.extra,
      useBase: topArch.useBase,
      routeName: topArch.routeName,
      questions: topArch.questions,
      matchNote: `工序「${raw}」经本地语义向量模型理解，最接近「${topArch.label}」操作机理（相似度 ${simText}，非关键词/白名单匹配），请核实该理解是否符合现场实际作业。`,
      basisTag: `语义向量理解（本地模型相似度 ${simText}）`,
    },
  };
}

export function decideEmbeddingStep(raw: string, vector: Float32Array): StepOverride {
  const guard = checkSemanticGuard(raw);
  if (!guard.ok) return { suppressUnmatchedHint: true, questions: [guard.message] };
  return decideStepFromScores(raw, scoreEmbedding(vector));
}

// Lazy singleton ONNX pipeline; local-only (never fetches remote files at runtime).
type Extractor = (texts: string[], opts: { pooling: string; normalize: boolean }) => Promise<{ dims: number[]; data: Float32Array }>;
let extractorPromise: Promise<Extractor> | null = null;
const queryCache = new Map<string, Float32Array>();

export function isLocalSemanticModelAvailable(): boolean {
  const modelDir = path.resolve(process.cwd(), process.env.SEMANTIC_MODEL_DIR || 'models/semantic', ARCHETYPE_MODEL);
  return (
    fs.existsSync(path.join(modelDir, 'config.json')) &&
    fs.existsSync(path.join(modelDir, 'tokenizer.json')) &&
    fs.existsSync(path.join(modelDir, 'onnx', 'model_quantized.onnx'))
  );
}

async function getExtractor(): Promise<Extractor> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const t = await import('@huggingface/transformers');
      t.env.allowLocalModels = true;
      t.env.allowRemoteModels = false;
      t.env.localModelPath = path.resolve(process.cwd(), process.env.SEMANTIC_MODEL_DIR || 'models/semantic');
      t.env.cacheDir = path.resolve(process.cwd(), 'models', 'cache');
      const pipe = await t.pipeline('feature-extraction', ARCHETYPE_MODEL, { dtype: 'q8' });
      return pipe as unknown as Extractor;
    })().catch((err) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

export async function embedStepPhrases(texts: string[]): Promise<Map<string, Float32Array>> {
  const result = new Map<string, Float32Array>();
  const misses: string[] = [];
  const missSet = new Set<string>();
  for (const raw of texts) {
    const key = raw.normalize('NFKC').trim();
    const cached = queryCache.get(key);
    if (cached) result.set(raw, cached);
    else if (!missSet.has(key)) {
      missSet.add(key);
      misses.push(key);
    }
  }
  if (misses.length) {
    const pipe = await getExtractor();
    // Run batch-size=1 per unique phrase on purpose: ONNX dynamic int8 quantization
    // computes activation scales over the whole input batch, so multi-sentence
    // batches yield slightly different vectors for the same phrase depending on
    // batch mates. Batch-size=1 makes each phrase vector a pure function of the
    // phrase text (verified cosine = 1.00000000 across calls), which guarantees
    // UI candidate lists and the "accept candidate" endpoint always agree.
    const dim = ARCHETYPE_DIM;
    for (const phrase of misses) {
      const out = await pipe([phrase], { pooling: ARCHETYPE_POOLING, normalize: true });
      const vec = out.data.slice(0, dim);
      if (queryCache.size >= 5000) queryCache.clear();
      queryCache.set(phrase, vec);
    }
    for (const raw of texts) {
      const key = raw.normalize('NFKC').trim();
      const vec = queryCache.get(key);
      if (vec) result.set(raw, vec);
    }
  }
  return result;
}

export async function resolveStepOverridesByName(names: string[]): Promise<Map<string, StepOverride>> {
  const out = new Map<string, StepOverride>();
  const toEmbed: string[] = [];
  const seen = new Set<string>();
  for (const raw of names) {
    if (out.has(raw)) continue;
    const guard = checkSemanticGuard(raw);
    if (!guard.ok) {
      out.set(raw, { suppressUnmatchedHint: true, questions: [guard.message] });
    } else if (!seen.has(raw)) {
      seen.add(raw);
      toEmbed.push(raw);
    }
  }
  if (toEmbed.length) {
    const vectors = await embedStepPhrases(toEmbed);
    for (const raw of toEmbed) {
      const vec = vectors.get(raw);
      if (vec) out.set(raw, decideEmbeddingStep(raw, vec));
    }
  }
  return out;
}
