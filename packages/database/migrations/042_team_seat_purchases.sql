-- Seats are bought as their own subscription: the same table as Pro, with plan
-- 'seats' and a quantity. Anything that asks "is this person on Pro?" must now
-- look at plan = 'pro' only, so a seat purchase never gives the buyer Pro.

ALTER TABLE billing_subscriptions DROP CONSTRAINT IF EXISTS billing_subscriptions_plan_check;
ALTER TABLE billing_subscriptions ADD CONSTRAINT billing_subscriptions_plan_check CHECK (plan IN ('pro', 'seats'));
ALTER TABLE billing_subscriptions ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100);

-- A member beyond the seats the owner has (a seat subscription ended or was reduced) stops
-- sharing the plan until a seat is free again. The newest members go first.
ALTER TABLE team_members ADD COLUMN IF NOT EXISTS over_limit boolean NOT NULL DEFAULT false;
