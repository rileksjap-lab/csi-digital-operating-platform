-- ════════════════════════════════════════════════════════════════════════════
-- Migration 063: read-only Auditor role
--
-- An Auditor can open every module and read it, but cannot change anything.
-- The application enforces this on the server, at the one place every API route
-- starts (requireAuth): an Auditor reads with the HOD's view of the CSI
-- department, and every request that writes is refused.
-- ════════════════════════════════════════════════════════════════════════════

INSERT INTO role (rolecode, rolename, capacityscope)
VALUES ('AUDITOR', 'Auditor', 'Self')
ON CONFLICT (rolecode) DO NOTHING;
