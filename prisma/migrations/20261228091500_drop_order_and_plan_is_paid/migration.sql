-- PR 1.2: remove manual order table and one-time paid-unlock columns.
-- Historical Order rows (1 row) and Plan rows with isPaid/paidAt set (1 row)
-- were exported to offline JSONL with a sha256 manifest before applying.
-- Export is already free; extended storage retention is governed by
-- User.storageSubscriptionEnd, never by Order or Plan.isPaid.

DROP TABLE IF EXISTS "Order";
ALTER TABLE "Plan" DROP COLUMN IF EXISTS "isPaid", DROP COLUMN IF EXISTS "paidAt";
