import { SYSTEM_PROMPT_V1 } from "./v1";

export const PROMPTS = {
  v1: SYSTEM_PROMPT_V1,
} as const;

export type PromptVersion = keyof typeof PROMPTS;
export const LATEST_PROMPT: PromptVersion = "v1";

export function isPromptVersion(value: string): value is PromptVersion {
  return value in PROMPTS;
}
