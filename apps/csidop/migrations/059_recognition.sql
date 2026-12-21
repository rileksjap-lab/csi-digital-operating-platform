-- ════════════════════════════════════════════════════════════════════════════
-- Migration 059: Recognition (points, badges and a leaderboard)
-- Depends on: 003 (STAFF), 023 (ROLE_PERMISSION), 056 (module list)
--
-- Design rules:
--   * Points are NEVER stored. They are worked out each time from the real
--     records (work orders, effort logs, evidence, certifications ...), so
--     there is nothing to keep in sync, nothing can be edited by hand, and a
--     change of rules applies straight away.
--   * Only the rules are stored: what each kind of event is worth, an optional
--     monthly cap per person, and the badges with their thresholds.
--   * Recognition only. It is separate from the KPI appraisal marks.
--   * Switched OFF until the HOD has reviewed the rules in the Setup tab.
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE recognition_setting (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deptid      UUID NOT NULL REFERENCES department(id) ON DELETE CASCADE,
    enabled     BOOLEAN NOT NULL DEFAULT false,
    topn        SMALLINT NOT NULL DEFAULT 5 CHECK (topn BETWEEN 3 AND 50),
    -- Events before this date earn nothing (leave empty to count from 1 January of the year).
    startsfrom  DATE,
    updatedat   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_recognition_setting_dept UNIQUE (deptid)
);
COMMENT ON TABLE recognition_setting IS 'One row per department. Recognition stays hidden from staff while enabled = false.';

CREATE TABLE recognition_rule (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(30)  NOT NULL,
    label       VARCHAR(80)  NOT NULL,
    description VARCHAR(300) NOT NULL,
    points      INT          NOT NULL DEFAULT 0 CHECK (points BETWEEN 0 AND 1000),
    -- Most points one person can earn from this rule in a month (NULL = no cap).
    monthlycap  INT          CHECK (monthlycap IS NULL OR monthlycap >= 0),
    active      BOOLEAN      NOT NULL DEFAULT true,
    sortorder   INT          NOT NULL DEFAULT 100,
    updatedat   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_recognition_rule_code UNIQUE (code),
    CONSTRAINT chk_recognition_rule_code CHECK (code IN (
        'wo_closed', 'wo_ontime', 'task_done', 'effort_day', 'evidence_added', 'discussion_post',
        'cert_verified', 'training_done', 'skill_assessed', 'it_quiz', 'tender_won'
    ))
);
COMMENT ON TABLE recognition_rule IS 'What each kind of event is worth. The code ties a rule to the query that counts it in the application.';

CREATE TABLE recognition_badge (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(30)  NOT NULL,
    name        VARCHAR(60)  NOT NULL,
    -- {n} is replaced by the threshold, so the text stays right when the HOD changes the number.
    description VARCHAR(200) NOT NULL,
    emoji       VARCHAR(8)   NOT NULL DEFAULT '🏅',
    rulecode    VARCHAR(30)  NOT NULL REFERENCES recognition_rule(code) ON UPDATE CASCADE,
    -- Awarded when the person's count of that event reaches this number ...
    threshold   INT          NOT NULL CHECK (threshold >= 1),
    -- ... within one month, or within the year.
    scope       VARCHAR(5)   NOT NULL CHECK (scope IN ('month', 'year')),
    active      BOOLEAN      NOT NULL DEFAULT true,
    sortorder   INT          NOT NULL DEFAULT 100,
    updatedat   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_recognition_badge_code UNIQUE (code)
);
COMMENT ON TABLE recognition_badge IS 'Badges are earned from the real count of events (not the capped points), so they stay fair when a cap is set.';

-- ── Starter rules: the HOD can change every number in Setup ────────────────
INSERT INTO recognition_rule (code, label, description, points, monthlycap, sortorder) VALUES
    ('wo_closed',       'Work order closed',              'A work order assigned to you was approved and closed.',                                10, NULL, 10),
    ('wo_ontime',       'Closed on or before the due date','Bonus on top of the above when the work order closed by its due date.',               5, NULL, 20),
    ('task_done',       'Task completed',                  'You completed a task on a work order.',                                                2, 20,   30),
    ('effort_day',      'Effort logged on time',           'A day with effort logged within 3 days of the work (one point per day).',              1, 22,   40),
    ('evidence_added',  'Evidence uploaded',               'You uploaded evidence or a deliverable on a work order.',                              2, 20,   50),
    ('discussion_post', 'Discussion reply',                'You posted in a work order discussion.',                                               1, 10,   60),
    ('cert_verified',   'Certification earned',            'A certification with an issue date in the period was verified.',                      20, NULL, 70),
    ('training_done',   'Training completed',              'A training plan item was marked completed.',                                          10, NULL, 80),
    ('skill_assessed',  'Skill self-assessment confirmed', 'Your skill self-assessment was reviewed and confirmed.',                               5, NULL, 90),
    ('it_quiz',         'IT knowledge quiz taken',         'You took the quarterly IT knowledge quiz.',                                            5, NULL, 100),
    ('tender_won',      'Tender won',                      'A tender work order assigned to you was recorded as won.',                            15, NULL, 110);

INSERT INTO recognition_badge (code, name, description, emoji, rulecode, threshold, scope, sortorder) VALUES
    ('closer',        'Closer',            'Closed {n} work orders in a month.',                 '✅', 'wo_closed',       5,  'month', 10),
    ('on_time',       'Always on time',    '{n} work orders closed by their due date in a month.', '⏱️', 'wo_ontime',     5,  'month', 20),
    ('steady_logger', 'Steady logger',     'Logged effort on {n} days in a month.',             '📅', 'effort_day',      18, 'month', 30),
    ('evidence_pro',  'Evidence champion', 'Uploaded {n} pieces of evidence in the year.',      '📎', 'evidence_added',  10, 'year',  40),
    ('team_player',   'Team player',       '{n} discussion replies in the year.',               '💬', 'discussion_post', 30, 'year',  50),
    ('certified',     'Certified',         'Earned {n} verified certification(s) this year.',       '🎓', 'cert_verified',   1,  'year',  60),
    ('learner',       'Lifelong learner',  'Completed {n} trainings in the year.',               '📚', 'training_done',   2,  'year',  70),
    ('deal_maker',    'Deal maker',        'Won {n} tender(s) this year.',                          '🏆', 'tender_won',      1,  'year',  80);

-- ── Module access: everyone in CSI can open Recognition ────────────────────
ALTER TABLE role_permission DROP CONSTRAINT chk_rp_module;
ALTER TABLE role_permission ADD CONSTRAINT chk_rp_module CHECK (ModuleCode IN (
    'dashboard','work_orders','wo_inbox','wo_progress','my_tasks',
    'workloads','capacity','kpi','skills','reports','admin','cmp','leave','recognition'
));
INSERT INTO role_permission (roleid, modulecode, accesslevel)
SELECT r.id, 'recognition', 'full' FROM role r
ON CONFLICT (roleid, modulecode) DO NOTHING;

-- ── Grants for the application role (no-op where it does not exist) ────────
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'csidop_app') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON recognition_setting, recognition_rule, recognition_badge TO csidop_app;
    END IF;
END $$;
