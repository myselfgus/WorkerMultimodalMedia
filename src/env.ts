import type { StudioAgent } from "./studio-agent";

export interface SecretStoreBinding {
  get(): Promise<string>;
}

export interface AgentMemoryProfile {
  remember(input: { content: string; sessionId?: string }): Promise<unknown>;
  recall(query: string, opts?: { responseLength?: "short" | "medium" | "long" }): Promise<{ answer?: string; memories?: unknown[] }>;
  ingest(messages: unknown[], opts?: { sessionId?: string }): Promise<unknown>;
  list(opts?: { limit?: number }): Promise<unknown>;
  getSummary(): Promise<unknown>;
}

export interface AgentMemoryBinding {
  getProfile(name: string): Promise<AgentMemoryProfile>;
}

export interface Env {
  BUCKET: R2Bucket;
  AI?: Ai;
  MYBROWSER?: Fetcher;
  LOADER?: unknown;
  MEMORY?: AgentMemoryBinding;
  STUDIO_AGENT: DurableObjectNamespace<StudioAgent>;
  STUDIO_WORKFLOW: Workflow;
  GEMINI_API_KEY?: string | SecretStoreBinding;
  GCP_SERVICE_ACCOUNT?: string | SecretStoreBinding;
  GCP_PROJECT_ID?: string;
  GCS_BUCKET?: string;
  GEMINI_API_BASE: string;
  DEFAULT_TTS_MODEL: string;
  DEFAULT_TEXT_MODEL: string;
  DEFAULT_IMAGE_MODEL: string;
  DEFAULT_VIDEO_MODEL: string;
  MEDIA_PREFIX: string;
}

export async function resolveSecret(binding?: string | SecretStoreBinding): Promise<string | undefined> {
  if (!binding) return undefined;
  if (typeof binding === "string") return binding.trim() || undefined;
  if (typeof binding.get === "function") {
    const val = await binding.get().catch(() => "");
    return val.trim() || undefined;
  }
  return undefined;
}

export async function resolveGeminiApiKey(env: Env): Promise<string> {
  const sa = await resolveSecret(env.GCP_SERVICE_ACCOUNT);
  if (sa) return sa;
  const key = await resolveSecret(env.GEMINI_API_KEY);
  if (key) return key;
  throw new Error("Missing GCP_SERVICE_ACCOUNT or GEMINI_API_KEY binding");
}
