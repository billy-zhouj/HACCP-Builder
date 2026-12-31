import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/infra/session';
import { apiHandler } from '@/infra/apiHandler';
import {
  getApp1HazardMatrix,
  getFsisHazardMatrix,
  getKnowledgeItemDetail,
  getPchfGuideTree,
  getSeafoodGuideTree,
  getFsisGuideTree,
  getRegulationSectionTree,
  queryKnowledgeCenter,
  getKnowledgeCatalog,
} from '@/modules/knowledge/knowledgeCatalog';
import { isLocatorQuery, mentionsFreshTea, retrieveKnowledgeSemantics } from '@/modules/knowledge/knowledgeHybridSearch';
import { knowledgeCoverageNotice } from '@/domain/knowledge/knowledgeApplicability';

export const dynamic = 'force-dynamic';

// Authenticated unified knowledge catalog lookup across:
// - official eCFR regulation text (21 CFR 117/120/123, 9 CFR 416/417)
// - GB / Codex / ISO / FSSC method & clause locator cards (no copyrighted standard full text)
// - PRP review prompts, non-binding guidance hazard references, and control basis cards.
// Returns paginated summaries; full regulation paragraphs are only returned via ?detail=<itemId>.
export const GET = apiHandler(async (req: Request) => {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: '未授权' }, { status: 401 });

  const url = new URL(req.url);
  if (url.searchParams.get('sectionTree') === '1') {
    return NextResponse.json(getRegulationSectionTree());
  }
  if (url.searchParams.get('pchfTree') === '1') {
    return NextResponse.json(getPchfGuideTree());
  }
  if (url.searchParams.get('seafoodTree') === '1') {
    return NextResponse.json(getSeafoodGuideTree());
  }
  if (url.searchParams.get('fsisTree') === '1') {
    return NextResponse.json(getFsisGuideTree());
  }
  if (url.searchParams.get('app1Matrix') === '1') {
    return NextResponse.json(getApp1HazardMatrix());
  }
  if (url.searchParams.get('fsisMatrix') === '1') {
    return NextResponse.json(getFsisHazardMatrix());
  }
  const detailId = (url.searchParams.get('detail') ?? '').trim();
  if (detailId) {
    const detail = getKnowledgeItemDetail(detailId);
    if (!detail) return NextResponse.json({ error: '未找到对应知识条目' }, { status: 404 });
    return NextResponse.json({ detail });
  }

  const rawLimit = Number(url.searchParams.get('limit') ?? 20);
  const rawOffset = Number(url.searchParams.get('offset') ?? 0);

  const hybrid = url.searchParams.get('mode') === 'hybrid';
  const rawQuery = url.searchParams.get('q') ?? '';
  const query = {
    category: url.searchParams.get('category'),
    regime: url.searchParams.get('regime'),
    part: url.searchParams.get('part'),
    kind: url.searchParams.get('kind'),
    q: rawQuery.slice(0, 160),
    limit: Number.isFinite(rawLimit) ? rawLimit : 20,
    offset: Number.isFinite(rawOffset) ? rawOffset : 0,
  };
  const semantic = hybrid
    ? await retrieveKnowledgeSemantics(getKnowledgeCatalog().items, { ...query, q: rawQuery })
    : undefined;
  const result = queryKnowledgeCenter(query, semantic);
  const coverageNotice = hybrid && rawQuery.trim() && !isLocatorQuery(rawQuery)
    ? knowledgeCoverageNotice({ total: result.total, freshTea: mentionsFreshTea(rawQuery.slice(0, 512)) })
    : undefined;
  return NextResponse.json({ ...result, ...(coverageNotice ? { coverageNotice } : {}) });
});
