export const STAGES: Record<string, string> = {
  agent: "Choose tool / answer",
  embed_question: "Search the Knowledge Base",
  read_resume: "Read resume",
  rank_jobs: "Rank jobs",
  classify: "Question type and sentiment",
  embed_kb: "Prepare the Knowledge Base",
};
export const MOOD_LABELS: Record<string, string> = { happy: "Happy", neutral: "Neutral", not_happy: "Not happy" };

/** Small costs need more decimals: ₹0.13, but ₹0.0003. */
export function money(usd: number, inrPerUsd: number): string {
  const inr = usd * inrPerUsd;
  return `₹${inr === 0 ? "0" : inr < 0.01 ? inr.toFixed(4) : inr.toFixed(2)}`;
}
