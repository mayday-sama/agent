import { SYSTEM_PROMPT_V1 } from "./v1";
import { SYSTEM_PROMPT_V2 } from "./v2";

export const PROMPTS = {
  v1: SYSTEM_PROMPT_V1,
  v2: SYSTEM_PROMPT_V2,
} as const;

export type PromptVersion = keyof typeof PROMPTS;
export const LATEST_PROMPT: PromptVersion = "v2";

export function isPromptVersion(value: string): value is PromptVersion {
  return value in PROMPTS;
}
