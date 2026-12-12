/**
 * The chat model behind every `agent.*` step.
 *
 * - Local (record): reads E2E_MODEL_BASE_URL, E2E_MODEL_ID, E2E_MODEL_API_KEY from
 *   the process environment only (exported in the shell profile). No dotenv file.
 *   A missing variable fails the run and names it.
 * - CI (replay): never reads those variables; every model call throws
 *   CI_MODEL_CALL_FORBIDDEN before any request is built, so a cache miss or a
 *   live-only step fails instead of spending tokens.
 */
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapLanguageModel, type LanguageModel } from "ai";

export const isCI = (env: NodeJS.ProcessEnv = process.env): boolean =>
  !["", "0", "false"].includes((env.CI ?? "").trim().toLowerCase());

const REQUIRED = ["E2E_MODEL_BASE_URL", "E2E_MODEL_ID"] as const;
const FORBIDDEN = "CI_MODEL_CALL_FORBIDDEN: CI replays the committed cache only; record locally";

function deny(): never {
  throw new Error(FORBIDDEN);
}

export function createModel(env: NodeJS.ProcessEnv = process.env): Exclude<LanguageModel, string> {
  if (isCI(env)) {
    const raw = createOpenAICompatible({
      name: "e2e-model",
      baseURL: "http://127.0.0.1:9/v1",
      fetch: Object.assign(async () => deny(), { preconnect: deny }) satisfies typeof fetch,
    }).chatModel("replay-only");
    return wrapLanguageModel({
      model: raw,
      middleware: {
        specificationVersion: "v4",
        wrapGenerate: async () => deny(),
        wrapStream: async () => deny(),
      },
    });
  }
  const baseURL = env.E2E_MODEL_BASE_URL?.trim();
  const modelId = env.E2E_MODEL_ID?.trim();
  const apiKey = env.E2E_MODEL_API_KEY?.trim();
  const missing = REQUIRED.filter((name) => (env[name]?.trim() ?? "") === "");
  if (baseURL === undefined || baseURL === "" || modelId === undefined || modelId === "") {
    throw new Error(
      `E2E model is not configured: export ${missing.join(", ")} in your shell profile (no .env file is read)`,
    );
  }
  return createOpenAICompatible({
    name: "e2e-model",
    baseURL,
    ...(apiKey !== undefined && apiKey !== "" ? { apiKey } : {}),
    supportsStructuredOutputs: true,
  }).chatModel(modelId);
}
