import { ConfigError } from "./config";
import { BudgetError, BusyError } from "./gemini";
import { ResumeError } from "./resume";

/** Turns an internal error into a message a visitor can act on. Details go to the server log only. */
export function friendlyError(error: unknown): { message: string; status: number } {
  if (error instanceof ResumeError) return { message: error.message, status: 400 };
  if (error instanceof BudgetError) return { message: "The assistant has reached its usage limit for this month. Please contact support@alumnx.com.", status: 429 };
  if (error instanceof BusyError) return { message: "The assistant is very busy right now. Please try again in a minute.", status: 503 };
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  if (error instanceof ConfigError && process.env.NODE_ENV !== "production") return { message: error.message, status: 500 };
  return { message: "Something went wrong on our side. Please try again.", status: 500 };
}

export const isUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
