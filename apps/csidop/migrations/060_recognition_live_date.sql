-- ════════════════════════════════════════════════════════════════════════════
-- Migration 060: Recognition, "live since" date
-- Depends on: 059
--
-- The "effort logged within 3 days" rule suits daily habit from now on, but
-- effort entered late for past months (before anyone was ranked) would earn
-- nothing, so the history would look empty. From now on:
--   * any day with effort logged BEFORE Recognition went live counts, however late it was entered;
--   * from the live date onwards the 3-day rule applies.
-- The live date is the day the HOD first switches Recognition on. Until then
-- (preview) the application treats today as the live date.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE recognition_setting ADD COLUMN livesince DATE;
COMMENT ON COLUMN recognition_setting.livesince IS 'Day Recognition was first switched on. Set once by the application and never moved, so history before it stays generous and new logging stays timely.';

-- Already switched on before this migration: treat today (Malaysia time) as the live date.
UPDATE recognition_setting
SET livesince = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date
WHERE enabled AND livesince IS NULL;

-- Reword the rule only if it still has the original text (the HOD may have edited it).
UPDATE recognition_rule
SET description = 'A day with effort logged. Before Recognition went live any logged day counts; after that it must be logged within 3 days of the work (one point per day).'
WHERE code = 'effort_day' AND description = 'A day with effort logged within 3 days of the work (one point per day).';
