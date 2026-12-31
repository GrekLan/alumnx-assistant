/** All settings live here. Secrets come only from environment variables. */
export const config = {
  get geminiKey() { return required("GEMINI_FDE_TALENT_HUNT_KEY"); },
  get geminiBaseUrl() { return process.env.GEMINI_BASE_URL || "https://fde-talent-hunt-geminikeys.onrender.com"; },
  get mcpUrl() { return required("ALUMNX_MCP_URL"); },
  get adminPassword() { return required("ADMIN_PASSWORD"); },
  get sessionSecret() { return required("SESSION_SECRET"); },

  model: "gemini-3.1-flash-lite",
  /** Used only when the main model returns 502 or 503, as the key instructions advise. */
  fallbackModel: "gemini-3.5-flash-lite",
  embeddingModel: "gemini-embedding-001",
  embeddingDims: 768,

  /** The updated Knowledge Base. The guide's older copy still has the old hunt dates. */
  kbDocId: process.env.KB_DOC_ID || "1XV5_rqBboCG7tc4SBrIL7GI1VSVTtpEV2TO4MlVrtyk",
  topChunks: 4,

  historyMessages: 10,
  maxMessageChars: 2000,
  maxResumeBytes: 4 * 1024 * 1024, // Vercel rejects request bodies above 4.5 MB
  maxResumeChars: 12000,
  messagesPerMinute: 6,
  /** The key's budget is $0.55 a month. Stop a little early so the app fails politely. */
  monthlyBudgetUsd: Number(process.env.MONTHLY_BUDGET_USD || 0.53),
  inrPerUsd: Number(process.env.INR_PER_USD || 93),
};

export class ConfigError extends Error {}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new ConfigError(`Missing setting: ${name}. Add it to .env (see .env.example).`);
  return value;
}
