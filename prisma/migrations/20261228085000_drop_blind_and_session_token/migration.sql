-- PR 1.1: drop unused blind-registry tables and unused SessionToken table.
-- All rows in BlindSigner (15), BlindEvent (6), BlindExposure (3) and SessionToken (0)
-- were exported to offline JSONL with a sha256 manifest before applying this migration.
--
-- Dropping BlindEvent and BlindExposure also drops their triggers
-- (blind_history and exposure_history).
-- IMPORTANT: do NOT drop deny_m1_audit_change() — it is still referenced by the
-- semantic_history trigger on "SemanticEvent" (kept until Phase 2B).

DROP TABLE IF EXISTS "BlindExposure";
DROP TABLE IF EXISTS "BlindEvent";
DROP TABLE IF EXISTS "BlindSigner";
DROP TABLE IF EXISTS "SessionToken";
