-- A refund in the payments ledger names the payment it refunds, so several
-- partial refunds of one payment are each kept, and a refund is only recorded
-- when its original payment (a Pro charge) is already in the ledger.

ALTER TABLE billing_payments ADD COLUMN IF NOT EXISTS refund_of text;

CREATE INDEX IF NOT EXISTS billing_payments_refund_of_idx ON billing_payments (provider, refund_of) WHERE refund_of IS NOT NULL;
