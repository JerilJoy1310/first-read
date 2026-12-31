import { generateText, isStepCount, NoObjectGeneratedError, NoOutputGeneratedError, Output, type ModelMessage, type ToolSet } from "ai";
import type { z } from "zod";

/**
 * One door to the models. Every agent goes through callAgent, so timing, tokens, cost and
 * the model that answered are recorded the same way for all of them.
 *
 * Two models: a fast one that reads documents, a stronger one that weighs what was read.
 * Both are set by environment variables, so a change of model is a change of configuration,
 * and the record shows which one was used on every file.
 */
export const MODELS = {
  reader: process.env.READER_MODEL ?? "anthropic/claude-haiku-5.5",
  analyst: process.env.ANALYST_MODEL ?? "anthropic/claude-sonnet-5.6",
};

/**
 * Submissions hold commercially sensitive data, so requests go only to providers that neither train
 * on it nor keep it. Switch this off only to try a model on made-up documents.
 */
const PRIVATE = process.env.PRIVATE_MODELS !== "off";

/** US dollars per million tokens, for the cost shown on each file. The gateway's own figure wins if it sends one. */
const PRICE: Record<string, [input: number, output: number]> = {
  "anthropic/claude-haiku-5.5": [0.1, 0.5],
  "anthropic/claude-haiku-4.5": [1, 5],
  "anthropic/claude-sonnet-5.6": [2, 10],
  "anthropic/claude-sonnet-5.5": [2, 10],
  "anthropic/claude-opus-5.6": [4, 20],
};

export interface AgentCall<S extends z.ZodType> {
  agent: string;
  model: keyof typeof MODELS;
  instructions: string;
  prompt: string | ModelMessage[];
  schema: S;
  tools?: ToolSet;
  /** Model turns allowed when the agent has tools. */
  maxSteps?: number;
  effort?: "none" | "low" | "medium" | "high";
}

export interface AgentResult<T> {
  output: T;
  model: string;
  tokensIn: number;
  tokensOut: number;
  cost: number;
  ms: number;
  /** Tools the agent chose to use, for the record. */
  toolCalls: { tool: string; input: unknown }[];
}

export type CallAgent = <S extends z.ZodType>(c: AgentCall<S>) => Promise<AgentResult<z.infer<S>>>;

/** An answer that does not fit the schema is worth one more try. Anything else has been retried already. */
export const callAgent: CallAgent = async (c) => {
  const until = Date.now() + LIMIT_MS;
  try {
    return await ask(c, until);
  } catch (e) {
    if (!NoObjectGeneratedError.isInstance(e) && !NoOutputGeneratedError.isInstance(e)) throw e;
    console.warn(`[agents] ${c.agent} gave an answer that does not fit, asking again`);
    return ask(c, until);
  }
};

/** Shorter than the time after which a silent run is picked up by another server. */
const LIMIT_MS = 140_000;

const ask = async <S extends z.ZodType>(c: AgentCall<S>, until: number): Promise<AgentResult<z.infer<S>>> => {
  const id = MODELS[c.model];
  const t0 = Date.now();
  const res = await generateText({
    model: id,
    instructions: c.instructions,
    ...(typeof c.prompt === "string" ? { prompt: c.prompt } : { messages: c.prompt }),
    output: Output.object({ schema: c.schema }),
    ...(c.tools ? { tools: c.tools, stopWhen: isStepCount(c.maxSteps ?? 6) } : {}),
    reasoning: c.effort ?? "none",
    maxOutputTokens: 16_000,
    maxRetries: 2,
    abortSignal: AbortSignal.timeout(Math.max(1_000, until - Date.now())),
    providerOptions: {
      gateway: {
        disallowPromptTraining: PRIVATE,
        zeroDataRetention: PRIVATE,
        tags: ["first-read", c.agent],
      },
    },
  });

  const tokensIn = res.usage.inputTokens ?? 0;
  const tokensOut = res.usage.outputTokens ?? 0;
  const [pi, po] = PRICE[id] ?? [0, 0];
  const reported = Number((res.providerMetadata?.gateway as { cost?: string | number } | undefined)?.cost);
  const single = res.steps.length <= 1 && Number.isFinite(reported) && reported > 0;
  return {
    output: res.output as never,
    model: id,
    tokensIn,
    tokensOut,
    cost: single ? reported : (tokensIn * pi + tokensOut * po) / 1e6,
    ms: Date.now() - t0,
    toolCalls: res.steps.flatMap((s) => s.toolCalls.map((t) => ({ tool: t.toolName, input: t.input }))),
  };
};
