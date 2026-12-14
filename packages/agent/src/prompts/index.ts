/**
 * System prompts live in prompts/<version>.md at the repository root, shared
 * with the Python agent. A leading HTML comment explains why the version
 * exists; it is not sent to the model.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "@soc/core/paths";

const DIR = join(ROOT, "prompts");

const versions = readdirSync(DIR)
  .filter((f) => /^v\d+\.md$/.test(f))
  .map((f) => f.slice(0, -3))
  .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

export type PromptVersion = string;

export const PROMPTS: Record<PromptVersion, string> = Object.fromEntries(
  versions.map((v) => [
    v,
    readFileSync(join(DIR, `${v}.md`), "utf8")
      .replace(/^<!--[\s\S]*?-->\s*/, "")
      .trim(),
  ]),
);

export const LATEST_PROMPT: PromptVersion = versions.at(-1) ?? "v1";

export function isPromptVersion(value: string): value is PromptVersion {
  return value in PROMPTS;
}
