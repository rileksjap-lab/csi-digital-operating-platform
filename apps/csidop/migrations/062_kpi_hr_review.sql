-- ════════════════════════════════════════════════════════════════════════════
-- Migration 062: KPI appraisal, HR fills in its own column in CSIDOP
-- Depends on: 043, 044
--
-- The paper form has an HOD column and an HR column for the 17 items (13 value
-- items and 4 bonus items). Until now HR received the finalised form by email
-- and typed its column in by hand. HR now opens the appraisal in CSIDOP, rates
-- every item itself and presses Complete.
--
--  * A new, deliberately narrow role "HR" (HR Officer). The application only lets
--    this role reach the HR review screens (enforced on the server).
--  * KPI_HR_RATING: HR's own rating per item. It is kept apart from the
--    superior's and the HOD's ratings while HR works. When HR completes the
--    review, HR's marks REPLACE the HOD's marks for the 17 items in the final
--    result (the stored total and outcome are recalculated); the HOD's own marks
--    are kept. Reopening the review puts the HOD's marks back.
--  * KPI_APPRAISAL.HrCompletedAt / HrCompletedBy: HR has finished its column.
--    The appraisal Status stays as it is (Finalised, SentToHR).
-- ════════════════════════════════════════════════════════════════════════════

INSERT INTO role (rolecode, rolename, capacityscope)
VALUES ('HR', 'HR Officer', 'Self')
ON CONFLICT (rolecode) DO NOTHING;

CREATE TABLE KPI_HR_RATING (
    Id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    AppraisalId UUID NOT NULL REFERENCES KPI_APPRAISAL(Id) ON DELETE CASCADE,
    ItemId      UUID NOT NULL REFERENCES KPI_ITEM(Id) ON DELETE RESTRICT,
    Rating      SMALLINT NOT NULL,
    Comment     TEXT,
    RatedBy     UUID NOT NULL REFERENCES STAFF(Id) ON DELETE RESTRICT,
    UpdatedAt   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_kpihrrating UNIQUE (AppraisalId, ItemId),
    CONSTRAINT chk_kpihrrating_rating CHECK (Rating BETWEEN 1 AND 10)
);
COMMENT ON TABLE KPI_HR_RATING IS 'HR''s own rating of each of the 17 appraisal items (the HR column of the form). Kept apart from the superior and HOD ratings. Once the review is completed, these replace the HOD''s marks for the 17 items in the result. The upper limit per item is the item''s ScaleMax, checked by the application.';

ALTER TABLE KPI_APPRAISAL ADD COLUMN HrCompletedAt TIMESTAMPTZ;
ALTER TABLE KPI_APPRAISAL ADD COLUMN HrCompletedBy UUID REFERENCES STAFF(Id) ON DELETE RESTRICT;
COMMENT ON COLUMN KPI_APPRAISAL.HrCompletedAt IS 'When HR finished its column of the form (all 17 items rated). NULL = still open for HR. The HOD or SVP can reopen it, which clears this.';

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'csidop_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON KPI_HR_RATING TO csidop_app;
    END IF;
END $$;
