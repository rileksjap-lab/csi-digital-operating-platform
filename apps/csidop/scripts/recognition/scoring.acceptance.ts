/**
 * Checks the Recognition scoring rules in src/lib/recognition/scoring.ts.
 * Standalone like scripts/cmp/calculations.acceptance.ts (Node 24 strips the
 * types natively); exits non-zero if any check fails.
 *
 *   node scripts/recognition/scoring.acceptance.ts
 */
import { pointsFor, scorePerson, rankPeople } from "../../src/lib/recognition/scoring.ts";
import type { Rule, Badge, Counts } from "../../src/lib/recognition/scoring.ts";

let failed = 0;
function check(name: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`}`);
}

const rule = (code: Rule["code"], points: number, monthlyCap: number | null = null, active = true): Rule =>
  ({ code, label: code, description: "", points, monthlyCap, active });
const badge = (code: string, ruleCode: Badge["ruleCode"], threshold: number, scope: Badge["scope"], active = true): Badge =>
  ({ code, name: code, description: "", emoji: "x", ruleCode, threshold, scope, active });
const months = (m: Record<number, number>) => Array.from({ length: 12 }, (_, i) => m[i + 1] ?? 0);

// ── pointsFor ────────────────────────────────────────────────────────────
check("RC01 points = count x value", pointsFor({ points: 10, monthlyCap: null }, 3), 30);
check("RC02 monthly cap cuts the total", pointsFor({ points: 2, monthlyCap: 20 }, 15), 20);
check("RC03 under the cap is untouched", pointsFor({ points: 2, monthlyCap: 20 }, 4), 8);
check("RC04 zero count is zero", pointsFor({ points: 10, monthlyCap: null }, 0), 0);
check("RC05 a rule worth 0 gives 0", pointsFor({ points: 0, monthlyCap: null }, 9), 0);

// ── scorePerson ──────────────────────────────────────────────────────────
const rules: Rule[] = [rule("wo_closed", 10), rule("wo_ontime", 5), rule("effort_day", 1, 22), rule("tender_won", 15, null, false)];
const badges: Badge[] = [
  badge("closer", "wo_closed", 5, "month"),
  badge("on_time", "wo_ontime", 5, "month"),
  badge("deal", "tender_won", 1, "year"),         // its rule is switched off, so the badge is hidden too
  badge("off", "wo_closed", 1, "year", false),    // switched off itself
];
const counts: Counts = {
  wo_closed: new Map([["a", months({ 3: 6, 4: 2 })]]),
  wo_ontime: new Map([["a", months({ 3: 4, 4: 2 })]]),
  effort_day: new Map([["a", months({ 3: 30 })]]),
  tender_won: new Map([["a", months({ 3: 1 })]]),
};

const mar = scorePerson(rules, badges, counts, "a", 3);
check("RS01 month points sum the active rules (capped effort)", mar.monthPoints, 6 * 10 + 4 * 5 + 22);
check("RS02 year points sum capped months", mar.yearPoints, 8 * 10 + 6 * 5 + 22);
check("RS03 inactive rule earns nothing", mar.breakdown.find((l) => l.code === "tender_won"), undefined);
check("RS04 cap is flagged when it bit", mar.breakdown.find((l) => l.code === "effort_day")?.monthCapped, true);
check("RS05 cap is not flagged when it did not bite", mar.breakdown.find((l) => l.code === "wo_closed")?.monthCapped, false);

const closer = mar.badges.find((b) => b.code === "closer");
check("RB01 month badge earned at the threshold", [closer?.earned, closer?.count], [true, 6]);
check("RB02 month badge uses the RAW count, not the capped points", mar.badges.find((b) => b.code === "on_time")?.earned, false);
check("RB03 badge on a switched-off rule is hidden", mar.badges.some((b) => b.code === "deal"), false);
check("RB04 switched-off badge is hidden", mar.badges.some((b) => b.code === "off"), false);

const apr = scorePerson(rules, badges, counts, "a", 4);
check("RB05 month badge not earned in a weaker month", apr.badges.find((b) => b.code === "closer")?.earned, false);
check("RB06 times earned counts months at or over the threshold", apr.badges.find((b) => b.code === "closer")?.times, 1);

const nobody = scorePerson(rules, badges, counts, "ghost", 3);
check("RS06 a person with no events scores 0 and still gets a full breakdown", [nobody.monthPoints, nobody.yearPoints, nobody.breakdown.length], [0, 0, 3]);

// year badge across months
const yRules: Rule[] = [rule("evidence_added", 2)];
const yBadges: Badge[] = [badge("pro", "evidence_added", 10, "year")];
const yCounts: Counts = { evidence_added: new Map([["a", months({ 1: 4, 5: 3, 11: 3 })]]) };
const y = scorePerson(yRules, yBadges, yCounts, "a", 2);
check("RB07 year badge sums across the year even if this month is empty", [y.badges[0].earned, y.badges[0].count, y.badges[0].times], [true, 10, 1]);

// ── rankPeople ───────────────────────────────────────────────────────────
const people = [
  { staffId: "1", name: "Aida", points: 50 },
  { staffId: "2", name: "Budi", points: 80 },
  { staffId: "3", name: "Chong", points: 50 },
  { staffId: "4", name: "Dewi", points: 0 },
  { staffId: "5", name: "Eka", points: 10 },
];
check("RK01 ordered by points, ties share a rank, next rank skips", rankPeople(people).map((r) => `${r.staffId}:${r.rank}`), ["2:1", "1:2", "3:2", "5:4"]);
check("RK02 people with 0 points are not listed", rankPeople(people).some((r) => r.staffId === "4"), false);
check("RK03 empty input gives an empty board", rankPeople([]), []);

console.log(failed === 0 ? "\nAll checks passed." : `\n${failed} check(s) FAILED.`);
process.exit(failed === 0 ? 0 : 1);
