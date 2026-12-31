/** USD per 1M tokens, from ai.google.dev/gemini-api/docs/pricing, checked 30 Dec 2026. */
interface Price { from: string; input: number; output: number }

const PRICES: Record<string, Price[]> = {
  "gemini-3.1-flash-lite": [{ from: "2026-01-01", input: 0.25, output: 1.5 }],
  "gemini-3.5-flash-lite": [{ from: "2026-01-01", input: 0.3, output: 2.5 }],
  "gemini-embedding-001": [{ from: "2026-01-01", input: 0.15, output: 0 }],
};

/** Prices carry a start date, so a price change never rewrites the cost of older calls. */
export function costUsd(model: string, inputTokens: number, outputTokens: number, at = new Date()): number {
  const day = at.toISOString().slice(0, 10);
  const price = PRICES[model]?.filter((p) => p.from <= day).at(-1);
  if (!price) throw new Error(`No price for ${model}. Add it to lib/pricing.ts.`);
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
