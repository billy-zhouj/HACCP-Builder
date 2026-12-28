import test from "node:test";
import assert from "node:assert/strict";
import { evaluateDecisionTree, toAnswers, controlLabels } from "../src/domain/ccp/ccpDecisionTree";

const values = [true, false, null] as const;
test("四问的 81 种组合：短路、重置和旧记录均按有效路径区分控制状态", () => {
  for (const a of values) for (const b of values) for (const c of values) for (const d of values) {
    const stored = {
      ccpStatus: "NOT_A_CCP",
      ccpQ1CanBeControlledByPrp: a, ccpQ2HasSpecificControlMeasures: b,
      ccpQ3WillLaterStepPreventOrEliminate: c, ccpQ4CanStepPreventOrEliminate: d,
    };
    const result = evaluateDecisionTree(toAnswers(stored));
    const path = [a,b,c,d].map(v => v === null ? "-" : Number(v)).join("");
    const expected = /^1/.test(path) ? "PRP" : /^(00|011)/.test(path) ? "PENDING_DOWNSTREAM"
      : path === "0100" ? "UNCONTROLLED" : path === "0101" ? "CCP" : "NOT_EVALUATED";
    assert.equal(result.controlStatus, expected, path);
    assert.equal(result.status, expected === "CCP" || expected === "NOT_EVALUATED" ? expected : "NOT_A_CCP", path);
    assert.equal(result.nextQuestion === null, expected !== "NOT_EVALUATED", path);
  }
  assert.match(controlLabels.UNCONTROLLED, /危害未受控/);
  assert.match(controlLabels.PENDING_DOWNSTREAM, /待确认/);
});
