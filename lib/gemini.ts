import { GoogleGenAI, ThinkingLevel, type Content, type FunctionDeclaration, type GenerateContentResponse } from "@google/genai";
import { config } from "./config";
import { query } from "./db";
import { costUsd } from "./pricing";

export type Stage = "agent" | "embed_question" | "read_resume" | "rank_jobs" | "classify" | "embed_kb";
/** Links each model call to the chat and the reply it belongs to. */
export interface Trace { conversationId?: string; queryId?: string }

export class BusyError extends Error {}
export class BudgetError extends Error {}

let client: GoogleGenAI | undefined;
function gemini() {
  client ??= new GoogleGenAI({
    apiKey: config.geminiKey,
    // Three tries must fit inside the 60 seconds a request may take.
    httpOptions: { baseUrl: config.geminiBaseUrl, timeout: 18_000 },
  });
  return client;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries short outages, and turns limits into errors the chat can explain. */
async function withRetry<T>(call: (attempt: number) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call(attempt);
    } catch (error: any) {
      const status = Number(error?.status);
      const message = String(error?.message ?? "");
      if (status === 429 && /budget/i.test(message)) throw new BudgetError("Monthly Gemini budget used up");
      const temporary = status === 429 || status >= 500 || /fetch failed|timeout|aborted/i.test(message);
      if (!temporary) throw error;
      if (attempt >= 2) throw new BusyError(`Gemini is busy (${status || "network"})`);
      await wait(status === 429 ? 6000 * (attempt + 1) : 1200 * (attempt + 1));
    }
  }
}

async function log(stage: Stage, model: string, input: number, output: number, trace: Trace, estimated = false) {
  await query(
    `INSERT INTO llm_calls (conversation_id, query_id, stage, model, input_tokens, output_tokens, estimated, cost_usd)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [trace.conversationId ?? null, trace.queryId ?? null, stage, model, input, output, estimated, costUsd(model, input, output)],
  );
}

export async function assertBudget() {
  const [row] = await query(`SELECT coalesce(sum(cost_usd), 0)::float8 AS spent FROM llm_calls WHERE created_at >= date_trunc('month', now())`);
  if (row.spent >= config.monthlyBudgetUsd) throw new BudgetError("Monthly Gemini budget used up");
}

export async function generate(options: {
  stage: Stage; trace?: Trace; system: string; contents: Content[];
  tools?: FunctionDeclaration[]; schema?: object; maxOutputTokens?: number;
}): Promise<GenerateContentResponse> {
  let model = config.model;
  const response = await withRetry(async (attempt) => {
    if (attempt === 2) model = config.fallbackModel;
    return gemini().models.generateContent({
      model,
      contents: options.contents,
      config: {
        systemInstruction: options.system,
        temperature: 0,
        maxOutputTokens: options.maxOutputTokens ?? 1200,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL }, // thinking tokens are billed as output
        ...(options.tools && { tools: [{ functionDeclarations: options.tools }] }),
        ...(options.schema && { responseMimeType: "application/json", responseJsonSchema: options.schema }),
      },
    });
  });
  const usage = response.usageMetadata;
  await log(options.stage, model, usage?.promptTokenCount ?? 0,
    (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0), options.trace ?? {});
  return response;
}

/** A call that must return JSON. */
export async function generateJson<T>(options: Omit<Parameters<typeof generate>[0], "contents" | "tools"> & { prompt: string; schema: object }): Promise<T> {
  const { prompt, ...rest } = options;
  const response = await generate({ ...rest, contents: [{ role: "user", parts: [{ text: prompt }] }] });
  return JSON.parse(response.text ?? "") as T;
}

export async function embed(texts: string[], kind: "document" | "question", trace: Trace = {}): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += 100) { // the key allows 100 texts per call
    const batch = texts.slice(i, i + 100);
    const result = await withRetry(() => gemini().models.embedContent({
      model: config.embeddingModel,
      contents: batch,
      config: { taskType: kind === "document" ? "RETRIEVAL_DOCUMENT" : "RETRIEVAL_QUERY", outputDimensionality: config.embeddingDims },
    }));
    for (const item of result.embeddings ?? []) vectors.push(item.values ?? []);
    // The embedding API returns no token count, so this one number is an estimate.
    await log(kind === "document" ? "embed_kb" : "embed_question", config.embeddingModel, estimateTokens(batch.join(" ")), 0, trace, true);
  }
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== config.embeddingDims)) {
    throw new Error("The embedding API returned an unexpected result.");
  }
  return vectors;
}

export const estimateTokens = (text: string) => Math.ceil(text.length / 4);
