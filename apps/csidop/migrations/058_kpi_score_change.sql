-- ════════════════════════════════════════════════════════════════════════════
-- Migration 058: KPI appraisal: record of marks changed by the SVP
-- Depends on: 043 (KPI_APPRAISAL, KPI_APPRAISAL_SCORE)
--
-- The SVP has the final say and may adjust any column of any appraisal until it is sent to HR.
-- Every adjustment must come with a reason. This table keeps one row per mark changed: who,
-- when, which column, the old and new mark, and the reason. It is shown to the HOD, the SVP
-- and in the report sent to HR, and never to the staff member. Append only: the application
-- role may insert and read, never update or delete.
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE KPI_SCORE_CHANGE (
    Id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    AppraisalId  UUID NOT NULL REFERENCES KPI_APPRAISAL(Id) ON DELETE CASCADE,
    LineId       UUID REFERENCES KPI_TEMPLATE_LINE(Id) ON DELETE RESTRICT,
    ItemId       UUID REFERENCES KPI_ITEM(Id) ON DELETE RESTRICT,
    Stage        VARCHAR(10) NOT NULL,
    OldRating    SMALLINT,
    NewRating    SMALLINT,
    Reason       TEXT NOT NULL,
    ChangedBy    UUID NOT NULL REFERENCES STAFF(Id) ON DELETE RESTRICT,
    ChangedAt    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_kpischange_target CHECK ((LineId IS NOT NULL)::int + (ItemId IS NOT NULL)::int = 1),
    CONSTRAINT chk_kpischange_stage CHECK (Stage IN ('self', 'reviewer', 'final')),
    CONSTRAINT chk_kpischange_reason CHECK (length(btrim(Reason)) >= 5)
);
COMMENT ON TABLE KPI_SCORE_CHANGE IS 'One row per mark the SVP changed on a KPI appraisal, with the mandatory reason. Hidden from the staff member; shown to the HOD, the SVP and HR.';

CREATE INDEX idx_kpischange_appraisal ON KPI_SCORE_CHANGE (AppraisalId, ChangedAt);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'csidop_app') THEN
        GRANT SELECT, INSERT ON KPI_SCORE_CHANGE TO csidop_app;
    END IF;
END $$;
