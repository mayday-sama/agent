import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { DATA_DIR } from "./paths";
import { type LabeledAlert, LabeledAlertSchema } from "./schemas";

export const EVAL_SET_PATH = join(DATA_DIR, "alerts/eval-set.json");

/** Loads and validates the hand-labeled alerts (the evaluation set). */
export async function loadEvalSet(): Promise<LabeledAlert[]> {
  const raw = JSON.parse(await readFile(EVAL_SET_PATH, "utf8"));
  return z.array(LabeledAlertSchema).parse(raw);
}
