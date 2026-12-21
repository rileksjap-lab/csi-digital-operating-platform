-- ════════════════════════════════════════════════════════════════════════════
-- Migration 061: Recognition, points for taking part in a tender
-- Depends on: 059, 060
--
-- "Tender participation" = the person assigned to a "Tender / RFP" work order
-- (the Opportunity Owner, the same definition the Tender OO leaderboard in
-- Reports uses), counted in the month that work order is closed. It is on top
-- of the normal "work order closed" points and of "tender won".
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE recognition_rule DROP CONSTRAINT chk_recognition_rule_code;
ALTER TABLE recognition_rule ADD CONSTRAINT chk_recognition_rule_code CHECK (code IN (
    'wo_closed', 'wo_ontime', 'task_done', 'effort_day', 'evidence_added', 'discussion_post',
    'cert_verified', 'training_done', 'skill_assessed', 'it_quiz', 'tender_won', 'tender_joined'
));

INSERT INTO recognition_rule (code, label, description, points, monthlyCap, sortorder) VALUES
    ('tender_joined', 'Tender bid taken part in',
     'You were the owner of a Tender / RFP work order that was closed (bid delivered), whether or not it was won.', 5, NULL, 105);

INSERT INTO recognition_badge (code, name, description, emoji, rulecode, threshold, scope, sortorder) VALUES
    ('bid_team', 'Bid team', 'Took part in {n} tender bids this year.', '📝', 'tender_joined', 3, 'year', 75);
