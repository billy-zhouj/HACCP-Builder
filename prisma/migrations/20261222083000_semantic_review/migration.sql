CREATE TABLE "SemanticEvent" (
 "seq" BIGSERIAL PRIMARY KEY, "revision" TEXT NOT NULL REFERENCES "StudyRevision"("id"),
 "actor" TEXT NOT NULL REFERENCES "User"("id"), "body" JSONB NOT NULL,"at" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX "SemanticEvent_revision_idx" ON "SemanticEvent"("revision");
CREATE TABLE "BlindSigner" (
 "site" TEXT NOT NULL REFERENCES "Site"("id"),"actor" TEXT NOT NULL REFERENCES "User"("id"),
 "role" TEXT NOT NULL CHECK ("role" IN ('author','reviewer','arbiter','custodian','runner')),
 "pem" TEXT NOT NULL,"enabled" BOOLEAN NOT NULL DEFAULT true, PRIMARY KEY("site","actor")
);
CREATE TABLE "BlindEvent" (
 "seal" TEXT NOT NULL, "phase" TEXT NOT NULL CHECK ("phase" IN ('SEALED','SCORED')),
 "site" TEXT NOT NULL REFERENCES "Site"("id"),"actor" TEXT NOT NULL REFERENCES "User"("id"),
 "body" TEXT NOT NULL, "at" TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY("seal","phase")
);
CREATE TABLE "BlindExposure" ("hash" TEXT PRIMARY KEY,"seal" TEXT NOT NULL);
CREATE FUNCTION deny_m1_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'append only'; END $$;
CREATE TRIGGER semantic_history BEFORE UPDATE OR DELETE ON "SemanticEvent" FOR EACH ROW EXECUTE FUNCTION deny_m1_audit_change();
CREATE TRIGGER blind_history BEFORE UPDATE OR DELETE ON "BlindEvent" FOR EACH ROW EXECUTE FUNCTION deny_m1_audit_change();
CREATE TRIGGER exposure_history BEFORE UPDATE OR DELETE ON "BlindExposure" FOR EACH ROW EXECUTE FUNCTION deny_m1_audit_change();
