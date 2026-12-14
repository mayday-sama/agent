import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { type LabeledAlert, LabeledAlertSchema } from "@soc/core/schemas";

/** The web app runs from apps/web: the repository root is two levels up. */
export const ROOT = resolve(process.cwd(), "../..");

export async function loadAlerts(): Promise<LabeledAlert[]> {
  const raw = JSON.parse(await readFile(resolve(ROOT, "data/alerts/eval-set.json"), "utf8"));
  return LabeledAlertSchema.array().parse(raw);
}
