/**
 * Regenerates committed golden-master snapshots intentionally.
 * Run: ./node_modules/.bin/tsx scripts/update-golden.ts
 * Never run automatically inside `npm test`; diffs in tests/golden/*.json must be reviewed in PR.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { computeGolden, GOLDEN_CASES } from '../tests/golden/compute';

async function main() {
  const dir = join(process.cwd(), 'tests/golden');
  mkdirSync(dir, { recursive: true });
  for (const id of GOLDEN_CASES) {
    const snapshot = await computeGolden(id) as any;
    writeFileSync(join(dir, `${id}.json`), JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
    console.log(id, {
      hazards: snapshot.hazardEvaluation.length,
      modes: snapshot.hazardEvaluation.map((x: any) => `${x.hazardId}:${x.mode}`),
      r1Steps: (snapshot.r1Screening as any[]).reduce((n: number, p: any) => n + p.steps.length, 0),
      r3Assessments: snapshot.r3Evidence?.assessments?.length ?? 0,
      blocks: Object.fromEntries(Object.entries(snapshot.docx).map(([k, v]) => [k, (v as unknown[]).length])),
    });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
