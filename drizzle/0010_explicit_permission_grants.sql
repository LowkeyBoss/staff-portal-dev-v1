-- Existing allows deliberately remain unmarked; never convert an implicit termination grant.
ALTER TABLE permission_overrides ADD COLUMN IF NOT EXISTS permission_granted_at timestamptz;
