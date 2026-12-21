// Recognition scoring. Pure functions only (no database, no imports) so the
// rules can be checked on their own: node scripts/recognition/scoring.acceptance.ts
//
// Inputs are plain counts of real events per person per month. Points are
// derived here every time; they are never stored.

export type RuleCode =
  | "wo_closed" | "wo_ontime" | "task_done" | "effort_day" | "evidence_added" | "discussion_post"
  | "cert_verified" | "training_done" | "skill_assessed" | "it_quiz" | "tender_won" | "tender_joined";

export interface Rule {
  code: RuleCode;
  label: string;
  description: string;
  points: number;
  /** Most points one person can earn from this rule in a single month. null = no cap. */
  monthlyCap: number | null;
  active: boolean;
}

export interface Badge {
  code: string;
  name: string;
  description: string;
  emoji: string;
  ruleCode: RuleCode;
  threshold: number;
  scope: "month" | "year";
  active: boolean;
}

/** counts[ruleCode][staffId] = 12 numbers, January first. */
export type Counts = Partial<Record<RuleCode, Map<string, number[]>>>;

export interface BreakdownLine {
  code: RuleCode;
  label: string;
  points: number;
  monthlyCap: number | null;
  monthCount: number;
  monthPoints: number;
  /** true when the monthly cap cut the points earned this month. */
  monthCapped: boolean;
  yearCount: number;
  yearPoints: number;
}

export interface BadgeProgress {
  code: string;
  name: string;
  description: string;
  emoji: string;
  scope: "month" | "year";
  count: number;
  threshold: number;
  earned: boolean;
  /** How many months of the year the badge was earned (month badges); 0 or 1 for year badges. */
  times: number;
}

export interface PersonScore {
  staffId: string;
  monthPoints: number;
  yearPoints: number;
  breakdown: BreakdownLine[];
  badges: BadgeProgress[];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Points for one rule in one month, after the monthly cap. */
export function pointsFor(rule: Pick<Rule, "points" | "monthlyCap">, count: number): number {
  if (count <= 0 || rule.points <= 0) return 0;
  const raw = count * rule.points;
  return rule.monthlyCap === null ? raw : Math.min(raw, rule.monthlyCap);
}

const monthsOf = (counts: Counts, code: RuleCode, staffId: string): number[] =>
  counts[code]?.get(staffId) ?? new Array(12).fill(0);

/** month is 1-12. Only active rules and badges count. */
export function scorePerson(rules: Rule[], badges: Badge[], counts: Counts, staffId: string, month: number): PersonScore {
  const mi = month - 1;
  const activeRules = rules.filter((r) => r.active);

  const breakdown: BreakdownLine[] = activeRules.map((r) => {
    const months = monthsOf(counts, r.code, staffId);
    const monthPoints = pointsFor(r, months[mi]);
    return {
      code: r.code, label: r.label, points: r.points, monthlyCap: r.monthlyCap,
      monthCount: months[mi], monthPoints,
      monthCapped: r.monthlyCap !== null && months[mi] * r.points > r.monthlyCap,
      yearCount: sum(months),
      // The year is the sum of the capped months, so a cap can never be dodged by waiting.
      yearPoints: sum(months.map((n) => pointsFor(r, n))),
    };
  });

  const activeCodes = new Set(activeRules.map((r) => r.code));
  const progress: BadgeProgress[] = badges
    .filter((b) => b.active && activeCodes.has(b.ruleCode))
    .map((b) => {
      const months = monthsOf(counts, b.ruleCode, staffId);
      const count = b.scope === "month" ? months[mi] : sum(months);
      const times = b.scope === "month" ? months.filter((n) => n >= b.threshold).length : sum(months) >= b.threshold ? 1 : 0;
      return {
        code: b.code, name: b.name, description: b.description, emoji: b.emoji, scope: b.scope,
        count, threshold: b.threshold, earned: count >= b.threshold, times,
      };
    });

  return {
    staffId,
    monthPoints: sum(breakdown.map((l) => l.monthPoints)),
    yearPoints: sum(breakdown.map((l) => l.yearPoints)),
    breakdown,
    badges: progress,
  };
}

export interface RankedEntry { rank: number; staffId: string; points: number }

/**
 * Standard competition ranking (1, 2, 2, 4): people with the same points share a rank.
 * Anyone with no points is left out, so the board never lists people for doing nothing.
 */
export function rankPeople(entries: { staffId: string; points: number; name: string }[]): RankedEntry[] {
  const earners = entries.filter((e) => e.points > 0).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  return earners.map((e) => ({
    rank: 1 + earners.filter((o) => o.points > e.points).length,
    staffId: e.staffId,
    points: e.points,
  }));
}
