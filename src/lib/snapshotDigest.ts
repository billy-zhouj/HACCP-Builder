import { createHash } from "node:crypto";

// Pure canonical JSON digest helpers (no database dependency).
export function snapshotDigest(payload: unknown) {
  function encode(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(encode).join(",")}]`;
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${encode(obj[k])}`).join(",")}}`;
  }
  return createHash("sha256").update(encode(JSON.parse(JSON.stringify(payload)))).digest("hex");
}

export function snapshotIntegrity(snapshot: { payload: unknown; sha256: string }) {
  const version = (snapshot.payload as { schemaVersion?: number } | null)?.schemaVersion;
  if (version === 1) return "LEGACY_UNVERIFIED";
  if (version !== 2 && version !== 3 && version !== 4 && version !== 5) return "UNSUPPORTED";
  return snapshotDigest(snapshot.payload) === snapshot.sha256 ? "VERIFIED" : "MISMATCH";
}
