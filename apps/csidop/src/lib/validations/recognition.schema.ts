import { z } from "zod";

const RULE_CODES = [
  "wo_closed", "wo_ontime", "task_done", "effort_day", "evidence_added", "discussion_post",
  "cert_verified", "training_done", "skill_assessed", "it_quiz", "tender_won", "tender_joined",
] as const;

export const recognitionConfigSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("setting.save"),
    enabled: z.boolean(),
    topN: z.number().int().min(3).max(50),
    startsFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2027-01-01").nullable(),
  }),
  z.object({
    op: z.literal("rule.save"),
    code: z.enum(RULE_CODES),
    points: z.number().int().min(0).max(1000),
    monthlyCap: z.number().int().min(0).max(100000).nullable(),
    active: z.boolean(),
  }),
  z.object({
    op: z.literal("badge.save"),
    code: z.string().regex(/^[a-z_]{2,30}$/),
    threshold: z.number().int().min(1).max(10000),
    active: z.boolean(),
  }),
]);
export type RecognitionConfigOp = z.infer<typeof recognitionConfigSchema>;

export const recognitionQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  staffId: z.string().uuid().optional(),
});
