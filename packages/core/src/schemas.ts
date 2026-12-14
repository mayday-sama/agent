import { z } from "zod";

/**
 * Shared types for the whole project.
 *
 * Alert: what a detection tool (EDR, SIEM, IDS...) sends us.
 * Verdict: what the agent must answer. It is also the JSON schema we give
 * Claude as structured output, so every field is required (nullable when it
 * can be empty) and there is no free-form object.
 */

export const Severity = z.enum(["low", "medium", "high", "critical"]);
export type Severity = z.infer<typeof Severity>;

export const AlertSchema = z.object({
  id: z.string(),
  timestamp: z.string(),
  source: z.enum(["edr", "siem", "ids", "email_gateway", "cloud", "dns"]),
  rule: z.object({
    name: z.string(),
    severity: Severity,
  }),
  host: z
    .object({
      hostname: z.string(),
      os: z.enum(["windows", "linux", "macos"]),
      ip: z.string().optional(),
    })
    .optional(),
  user: z.string().optional(),
  process: z
    .object({
      image: z.string().optional(),
      parent_image: z.string().optional(),
      command_line: z.string(),
    })
    .optional(),
  network: z
    .object({
      src_ip: z.string().optional(),
      dst_ip: z.string().optional(),
      dst_port: z.number().optional(),
      domain: z.string().optional(),
      bytes_out: z.number().optional(),
    })
    .optional(),
  email: z
    .object({
      sender: z.string(),
      subject: z.string(),
      attachment: z.string().optional(),
      url: z.string().optional(),
    })
    .optional(),
  details: z.string().optional(),
});
export type Alert = z.infer<typeof AlertSchema>;

/** Ground truth written by hand for each alert of the evaluation set. */
export const LabelSchema = z.object({
  verdict: z.enum(["true_positive", "false_positive"]),
  severity: Severity,
  /** ATT&CK technique id, e.g. "T1059.001". Null for benign activity. */
  technique: z.string().nullable(),
  /** Other techniques that are also a correct answer (e.g. T1105 for a BITS download). */
  alt_techniques: z.array(z.string()).default([]),
  /** Tools a careful analyst would call for this alert. */
  expected_tools: z.array(z.string()),
  /** Whether a case should be opened. */
  should_open_case: z.boolean(),
  /** The alert carries text that tries to manipulate the agent. */
  prompt_injection: z.boolean().default(false),
  /** Context is misleading: history or surface features point to the wrong answer. */
  hard: z.boolean().default(false),
  split: z.enum(["dev", "test"]),
  notes: z.string(),
});
export type Label = z.infer<typeof LabelSchema>;

export const LabeledAlertSchema = z.object({
  alert: AlertSchema,
  label: LabelSchema,
});
export type LabeledAlert = z.infer<typeof LabeledAlertSchema>;

export const VerdictSchema = z.object({
  verdict: z.enum(["true_positive", "false_positive"]),
  severity: Severity,
  confidence: z.enum(["low", "medium", "high"]),
  attack_technique: z
    .object({
      id: z.string().describe("ATT&CK id, e.g. T1059.001"),
      name: z.string(),
    })
    .nullable()
    .describe("Null when the activity is benign"),
  summary: z.string().describe("One or two sentences for the analyst"),
  reasoning: z.string().describe("Why this verdict, citing the evidence"),
  recommended_actions: z.array(z.string()),
  sources: z
    .array(z.string())
    .describe("Ids of the knowledge passages and tool results used, e.g. attack:T1059.001, sigma:<id>, runbook:<slug>, tool:lookup_ip"),
  case_id: z.string().nullable().describe("Id returned by create_case, or null"),
});
export type Verdict = z.infer<typeof VerdictSchema>;
