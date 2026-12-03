import Anthropic from "@anthropic-ai/sdk";

// Model used for the in-app assistant and PDF extraction. Override with
// HEADWATERS_AI_MODEL to move to a newer Claude model without a code change.
export const DEFAULT_AI_MODEL = "claude-sonnet-4-5";

export function getAiModel(): string {
  return process.env.HEADWATERS_AI_MODEL?.trim() || DEFAULT_AI_MODEL;
}

/** True when an Anthropic API key is available (standard or legacy Replit variable). */
export function isAiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY);
}

/**
 * Anthropic client. Reads ANTHROPIC_API_KEY (and optional ANTHROPIC_BASE_URL).
 * The AI_INTEGRATIONS_* variables from the Replit build still work as a fallback.
 */
export function getAnthropicClient(): Anthropic {
  return new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY || process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY,
    baseURL: process.env.ANTHROPIC_BASE_URL || process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL || undefined,
  });
}
