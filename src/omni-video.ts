import { type Env, resolveSecret } from "./env";
import { base64ToUint8Array, getGoogleOAuthToken } from "./gemini-client";

/**
 * Geração de vídeo com Gemini Omni pela Interactions API da Vertex AI
 * (docs.cloud.google.com/vertex-ai/generative-ai/docs/video/generate-videos-from-text, seção Gemini Omni).
 *   POST https://aiplatform.googleapis.com/v1beta1/projects/{projeto}/locations/global/interactions
 *   Authorization: Bearer <OAuth da conta de serviço>   (Omni na Vertex não aceita chave de API)
 *   {
 *     "model": "gemini-omni-1.2-flash",
 *     "background": true,
 *     "input": [{ "type": "text", "text": "..." }],
 *     "response_format": [{ "type": "video", "delivery": "inline", "aspect_ratio": "16:9", "duration": "10s" }],
 *     "generation_config": { "video_config": { "task": "text_to_video" } }
 *   }
 * Responde com { id, status: "in_progress" }; GET .../interactions/{id} até status "completed".
 * O vídeo vem em steps[] -> content[] -> { type: "video", mime_type, data | uri }.
 * Testado em 2026-12-03 no projeto zerozero44: 3 s de vídeo em ~28 s.
 */

export const OMNI_VIDEO_MODEL = "gemini-omni-1.2-flash";
export const OMNI_MIN_DURATION_SECONDS = 3;
export const OMNI_MAX_DURATION_SECONDS = 15;
export const OMNI_DEFAULT_DURATION_SECONDS = 10;
export const OMNI_LOCATION = "global";

const POLL_INTERVAL_MS = 10_000;
const POLL_DEADLINE_MS = 13 * 60_000;

export interface OmniVideoInput {
  prompt: string;
  model?: string;
  durationSeconds?: number;
  aspectRatio?: "16:9" | "9:16";
}

export interface OmniVideoResult {
  bytes: Uint8Array;
  mimeType: string;
  model: string;
  interactionId: string;
  duration: string;
  status: string;
}

export function normalizeOmniDuration(value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/s$/i, ""));
  if (!Number.isFinite(n) || n <= 0) return OMNI_DEFAULT_DURATION_SECONDS;
  return Math.min(Math.max(Math.round(n), OMNI_MIN_DURATION_SECONDS), OMNI_MAX_DURATION_SECONDS);
}

export function buildOmniRequestBody(input: OmniVideoInput): Record<string, unknown> {
  const model = (input.model || OMNI_VIDEO_MODEL).replace(/^models\//, "").replace(/^.*\/models\//, "");
  const duration = normalizeOmniDuration(input.durationSeconds) + "s";
  const responseFormat: Record<string, unknown> = { type: "video", delivery: "inline", duration };
  if (input.aspectRatio === "9:16" || input.aspectRatio === "16:9") responseFormat.aspect_ratio = input.aspectRatio;
  return {
    model,
    background: true,
    input: [{ type: "text", text: input.prompt }],
    response_format: [responseFormat],
    generation_config: { video_config: { task: "text_to_video" } }
  };
}

export function omniInteractionsUrl(base: string, projectId: string): string {
  return base.replace(/\/+$/, "") + "/v1beta1/projects/" + projectId + "/locations/" + OMNI_LOCATION + "/interactions";
}

interface OmniAuth {
  sa: string;
  projectId: string;
}

async function resolveOmniAuth(env: Env): Promise<OmniAuth> {
  const key = await resolveSecret(env.GEMINI_API_KEY);
  const sa = (await resolveSecret(env.GCP_SERVICE_ACCOUNT)) || (key && key.startsWith("{") ? key : undefined);
  if (!sa) throw new Error("Gemini Omni (Vertex): binding GCP_SERVICE_ACCOUNT ausente; a Vertex não aceita chave de API para o Omni");
  let projectId = env.GCP_PROJECT_ID || "";
  if (!projectId) {
    try {
      projectId = JSON.parse(sa).project_id || "";
    } catch {
      // sem project_id no JSON
    }
  }
  if (!projectId) throw new Error("Gemini Omni (Vertex): GCP_PROJECT_ID ausente");
  return { sa, projectId };
}

async function authHeaders(auth: OmniAuth): Promise<Record<string, string>> {
  const token = await getGoogleOAuthToken(auth.sa);
  return { Authorization: "Bearer " + token, "x-goog-user-project": auth.projectId };
}

type VideoItem = { type?: string; mime_type?: string; mimeType?: string; data?: string; uri?: string };

/** Procura o item { type: "video", data | uri } em qualquer ponto da resposta (steps, outputs, output_video). */
export function findVideoItem(node: unknown, depth = 0): VideoItem | undefined {
  if (!node || typeof node !== "object" || depth > 12) return undefined;
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i--) {
      const hit = findVideoItem(node[i], depth + 1);
      if (hit) return hit;
    }
    return undefined;
  }
  const obj = node as Record<string, unknown>;
  const mime = String(obj.mime_type ?? obj.mimeType ?? "");
  if ((obj.type === "video" || mime.startsWith("video/")) && (typeof obj.data === "string" || typeof obj.uri === "string")) {
    return obj as VideoItem;
  }
  for (const k of ["steps", "outputs", "output_video", "content", "parts"]) {
    if (k in obj) {
      const hit = findVideoItem(obj[k], depth + 1);
      if (hit) return hit;
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (["steps", "outputs", "output_video", "content", "parts", "data"].includes(k)) continue;
    if (v && typeof v === "object") {
      const hit = findVideoItem(v, depth + 1);
      if (hit) return hit;
    }
  }
  return undefined;
}

function describeShape(raw: any): string {
  const steps = Array.isArray(raw?.steps)
    ? raw.steps.map((s: any) => (s?.type || "?") + "[" + (Array.isArray(s?.content) ? s.content.map((c: any) => c?.type || "?").join(",") : "") + "]").join(" ")
    : "sem steps";
  return "status=" + (raw?.status ?? "?") + " keys=" + Object.keys(raw || {}).join(",") + " steps=" + steps;
}

async function downloadVideoUri(uri: string, auth: OmniAuth): Promise<Uint8Array> {
  const res = await fetch(uri, { headers: await authHeaders(auth), redirect: "follow" });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("Gemini Omni: download do vídeo HTTP " + res.status + ": " + t.slice(0, 300));
  }
  return new Uint8Array(await res.arrayBuffer());
}

const FAILED_STATUSES = new Set(["failed", "cancelled", "canceled", "error", "expired"]);

export async function generateOmniVideo(env: Env, input: OmniVideoInput): Promise<OmniVideoResult> {
  const prompt = String(input.prompt || "").trim();
  if (!prompt) throw new Error("Gemini Omni: prompt vazio");
  const body = buildOmniRequestBody({ ...input, prompt });
  const auth = await resolveOmniAuth(env);
  const baseUrl = omniInteractionsUrl(env.GEMINI_API_BASE || "https://aiplatform.googleapis.com", auth.projectId);

  const res = await fetch(baseUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders(auth)) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(2 * 60_000)
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("Gemini Omni (" + body.model + ") HTTP " + res.status + ": " + t.slice(0, 600));
  }

  let raw = (await res.json()) as any;
  const interactionId = String(raw?.id ?? "");
  const deadline = Date.now() + POLL_DEADLINE_MS;
  while (!findVideoItem(raw) && String(raw?.status ?? "") !== "completed") {
    const status = String(raw?.status ?? "");
    if (FAILED_STATUSES.has(status.toLowerCase())) {
      throw new Error("Gemini Omni (" + body.model + ") terminou com status " + status + ": " + JSON.stringify(raw?.error ?? raw).slice(0, 600));
    }
    if (!interactionId) throw new Error("Gemini Omni (" + body.model + ") sem id para acompanhar: " + describeShape(raw));
    if (Date.now() > deadline) throw new Error("Gemini Omni (" + body.model + ") passou de 13 min sem concluir (" + interactionId + ")");
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const poll = await fetch(baseUrl + "/" + encodeURIComponent(interactionId), {
      headers: await authHeaders(auth),
      signal: AbortSignal.timeout(60_000)
    });
    if (!poll.ok) {
      const t = await poll.text().catch(() => "");
      throw new Error("Gemini Omni: consulta " + interactionId + " HTTP " + poll.status + ": " + t.slice(0, 600));
    }
    raw = await poll.json();
  }

  const item = findVideoItem(raw);
  if (!item) {
    throw new Error("Gemini Omni (" + body.model + ") não retornou vídeo: " + describeShape(raw));
  }

  const bytes = typeof item.data === "string" && item.data
    ? base64ToUint8Array(item.data)
    : await downloadVideoUri(String(item.uri), auth);

  const format = (body.response_format as Array<Record<string, unknown>>)[0]!;
  return {
    bytes,
    mimeType: item.mime_type || item.mimeType || "video/mp4",
    model: String(body.model),
    interactionId,
    duration: String(format.duration),
    status: String(raw?.status ?? "")
  };
}
