import test from "node:test";
import assert from "node:assert/strict";
import { compareFacts, replayComparison } from "../src/lib/studyComparison";
import { snapshotDigest } from "../src/lib/snapshotDigest";

const a = {id:"a", field:"规格", scope:"甲", status:"CONFIRMED" as const, value:"1kg", sources:[{anchorId:"x",batchId:"b",at:"A1",raw:"1kg",fileVersionId:"v",fileName:"a",sha256:"digest"}]};
const b = {...a,id:"b",sources:[{...a.sources[0],anchorId:"y",fileVersionId:"w",fileName:"b"}]};
test("同内容异名保留业务版本，不重复计算原件", () => {
  const [group] = compareFacts([a,b]);
  assert.equal(group.fileVersionCount,2);
  assert.equal(group.knownContentCount,1);
  assert.equal(group.comparison,"TEXT_MATCHES");
});
test("文本不同仅提示差异，不更改人工判断，顺序可重现", () => {
  const other = {...b,value:"1000g"};
  const groups = compareFacts([other,a]);
  assert.deepEqual(groups,compareFacts([a,other]));
  assert.equal(groups[0].comparison,"TEXT_DIFFERS");
  assert.equal(groups[0].facts[1].status,"CONFIRMED");
});
test("隔离范围和字段，排除已否决事实", () => {
  assert.deepEqual(compareFacts([a,{...b,scope:"乙"},{...b,id:"c",field:"净含量"},{...b,id:"d",status:"REJECTED"}]),[]);
});
test("缺失摘要不作为独立原件", () => {
  const [group] = compareFacts([a,{...b,sources:[{...b.sources[0],sha256:null}]}]);
  assert.equal(group.missingProvenance,true);
  assert.equal(group.knownContentCount,1);
});
test("回放必须通过摘要、修订归属及内容结构校验", () => {
  const payload = {schemaVersion:2,studyId:"s",revisionId:"r",facts:[a,b]};
  const snap = {payload,sha256:snapshotDigest(payload)};
  assert.deepEqual(replayComparison(snap,"s","r"),compareFacts([a,b]));
  for (const invalid of [null,{...snap,sha256:"bad"},{...snap,payload:{schemaVersion:1}}]) {
    assert.throws(()=>replayComparison(invalid,"s","r"),{code:"COMPARISON_UNVERIFIED"});
  }
  assert.throws(()=>replayComparison(snap,"s","other"),{code:"COMPARISON_INVALID"});
  const broken = {...payload,facts:[{}]};
  assert.throws(()=>replayComparison({payload:broken,sha256:snapshotDigest(broken)},"s","r"),{code:"COMPARISON_INVALID"});
});
