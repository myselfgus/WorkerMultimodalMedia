import { WorkerEntrypoint } from "cloudflare:workers";
import type { KumoUiTree } from "./artifacts";
import type { Env } from "./env";
import type { SpeakerConfig } from "./gemini-client";
import { executeTool, handleMcp, TOOLS } from "./mcp";

const DEFAULT_ORIGIN = "https://wmm.exemplo.dev";

export interface WmmSpeechInput {
  text: string;
  title?: string;
  voiceName?: string;
  languageCode?: string;
  style?: string;
  rewriteForSpeech?: boolean;
  model?: string;
  workspaceId?: string;
  speakers?: SpeakerConfig[];
}

export interface WmmPresentationInput {
  topicOrContent: string;
  slideCount?: number;
  languageCode?: string;
  voiceName?: string;
  generateAudio?: boolean;
  generateImages?: boolean;
  workspaceId?: string;
}

export interface WmmMermaidInput {
  title?: string;
  promptOrCode: string;
  diagramType?: string;
  workspaceId?: string;
}

export interface WmmDocumentInput {
  title?: string;
  topicOrMarkdown: string;
  generateFromPrompt?: boolean;
  withAudioNarration?: boolean;
  voiceName?: string;
  languageCode?: string;
  workspaceId?: string;
}

export interface WmmDataTableInput {
  title?: string;
  promptOrJson: string;
  columns?: string[];
  rows?: Array<Record<string, string | number>>;
  workspaceId?: string;
}

export interface WmmUiSurfaceInput {
  title?: string;
  prompt: string;
  tree?: KumoUiTree;
  workspaceId?: string;
}

export interface WmmImageInput {
  prompt: string;
  title?: string;
  model?: string;
  workspaceId?: string;
}

export interface WmmVideoInput {
  prompt?: string;
  operationName?: string;
  title?: string;
  aspectRatio?: "16:9" | "9:16";
  model?: string;
  workspaceId?: string;
}

export interface WmmOmniVideoInput {
  prompt?: string;
  taskId?: string;
  durationSeconds?: number;
  aspectRatio?: "16:9" | "9:16";
  title?: string;
  model?: string;
  workspaceId?: string;
}

export interface WmmWorkspaceStateInput {
  workspaceId?: string;
  action?: "get" | "update" | "add_note";
  title?: string;
  description?: string;
  defaultVoice?: string;
  note?: string;
}

export interface WmmMemoryRememberInput {
  content: string;
  profile?: string;
  sessionId?: string;
}

export interface WmmMemoryRecallInput {
  query: string;
  profile?: string;
}

export interface WmmListAssetsInput {
  limit?: number;
  kind?: "audio" | "presentation" | "document" | "mermaid" | "sheet" | "image" | "video" | "genui";
  workspaceId?: string;
}

/**
 * Interface estrutural canônica para outros Workers/Agents copiarem ou importarem
 * ao declarar `{ "binding": "WMM", "service": "wmm", "entrypoint": "WmmRPC" }` no wrangler.jsonc.
 */
export interface WmmApi {
  health(): Promise<{ ok: boolean; service: string; version: string; tools: string[] }>;
  listTools(): Promise<typeof TOOLS>;
  callTool(name: string, args?: Record<string, unknown>): Promise<unknown>;
  // 1..14 em camelCase
  listVoicesAndModels(): Promise<unknown>;
  rewriteForTts(input: { text: string; languageCode?: string }): Promise<unknown>;
  generateSpeech(input: WmmSpeechInput): Promise<unknown>;
  generateImage(input: WmmImageInput): Promise<unknown>;
  generateVideo(input: WmmVideoInput): Promise<unknown>;
  generateOmniVideo(input: WmmOmniVideoInput): Promise<unknown>;
  generatePresentation(input: WmmPresentationInput): Promise<unknown>;
  createMermaidDiagram(input: WmmMermaidInput): Promise<unknown>;
  createDocument(input: WmmDocumentInput): Promise<unknown>;
  createDataTable(input: WmmDataTableInput): Promise<unknown>;
  generateUiSurface(input: WmmUiSurfaceInput): Promise<unknown>;
  workspaceState(input?: WmmWorkspaceStateInput): Promise<unknown>;
  memoryRemember(input: WmmMemoryRememberInput): Promise<unknown>;
  memoryRecall(input: WmmMemoryRecallInput): Promise<unknown>;
  listMediaAssets(input?: WmmListAssetsInput): Promise<unknown>;
  listAssets(limit?: number, kind?: string, workspaceId?: string): Promise<unknown>;
}

export class WmmRPC extends WorkerEntrypoint<Env> implements WmmApi {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      return handleMcp(request, this.env);
    }
    return Response.json({
      ok: true,
      service: "wmm",
      entrypoint: "WmmRPC",
      tools: TOOLS.map((t) => t.name)
    });
  }

  async health() {
    return {
      ok: true,
      service: "wmm",
      version: "0.2.0",
      tools: TOOLS.map((t) => t.name)
    };
  }

  async listTools() {
    return TOOLS;
  }

  async callTool(name: string, args: Record<string, unknown> = {}) {
    return executeTool(this.env, DEFAULT_ORIGIN, name, args);
  }

  // ── 1. list_voices_and_models ─────────────────────────────────────────
  async listVoicesAndModels() {
    return executeTool(this.env, DEFAULT_ORIGIN, "list_voices_and_models", {});
  }
  async list_voices_and_models() {
    return this.listVoicesAndModels();
  }

  // ── 2. rewrite_for_tts ────────────────────────────────────────────────
  async rewriteForTts(input: { text: string; languageCode?: string }) {
    return executeTool(this.env, DEFAULT_ORIGIN, "rewrite_for_tts", input as Record<string, unknown>);
  }
  async rewrite_for_tts(input: { text: string; languageCode?: string }) {
    return this.rewriteForTts(input);
  }

  // ── 3. generate_speech ────────────────────────────────────────────────
  async generateSpeech(input: WmmSpeechInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "generate_speech", input as unknown as Record<string, unknown>);
  }
  async generate_speech(input: WmmSpeechInput) {
    return this.generateSpeech(input);
  }

  // ── 4. generate_image ─────────────────────────────────────────────────
  async generateImage(input: WmmImageInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "generate_image", input as unknown as Record<string, unknown>);
  }
  async generate_image(input: WmmImageInput) {
    return this.generateImage(input);
  }

  // ── 5. generate_video ─────────────────────────────────────────────────
  async generateVideo(input: WmmVideoInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "generate_video", input as unknown as Record<string, unknown>);
  }
  async generate_video(input: WmmVideoInput) {
    return this.generateVideo(input);
  }

  // ── 5b. generate_omni_video ────────────────────────────────────────────
  async generateOmniVideo(input: WmmOmniVideoInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "generate_omni_video", input as unknown as Record<string, unknown>);
  }
  async generate_omni_video(input: WmmOmniVideoInput) {
    return this.generateOmniVideo(input);
  }

  // ── 6. generate_presentation ──────────────────────────────────────────
  async generatePresentation(input: WmmPresentationInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "generate_presentation", input as unknown as Record<string, unknown>);
  }
  async generate_presentation(input: WmmPresentationInput) {
    return this.generatePresentation(input);
  }

  // ── 7. create_mermaid_diagram ─────────────────────────────────────────
  async createMermaidDiagram(input: WmmMermaidInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "create_mermaid_diagram", input as unknown as Record<string, unknown>);
  }
  async create_mermaid_diagram(input: WmmMermaidInput) {
    return this.createMermaidDiagram(input);
  }

  // ── 8. create_document ────────────────────────────────────────────────
  async createDocument(input: WmmDocumentInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "create_document", input as unknown as Record<string, unknown>);
  }
  async create_document(input: WmmDocumentInput) {
    return this.createDocument(input);
  }

  // ── 9. create_data_table ──────────────────────────────────────────────
  async createDataTable(input: WmmDataTableInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "create_data_table", input as unknown as Record<string, unknown>);
  }
  async create_data_table(input: WmmDataTableInput) {
    return this.createDataTable(input);
  }

  // ── 10. generate_ui_surface ───────────────────────────────────────────
  async generateUiSurface(input: WmmUiSurfaceInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "generate_ui_surface", input as unknown as Record<string, unknown>);
  }
  async generate_ui_surface(input: WmmUiSurfaceInput) {
    return this.generateUiSurface(input);
  }

  // ── 11. workspace_state ───────────────────────────────────────────────
  async workspaceState(input: WmmWorkspaceStateInput = {}) {
    return executeTool(this.env, DEFAULT_ORIGIN, "workspace_state", input as unknown as Record<string, unknown>);
  }
  async workspace_state(input: WmmWorkspaceStateInput = {}) {
    return this.workspaceState(input);
  }

  // ── 12. memory_remember ───────────────────────────────────────────────
  async memoryRemember(input: WmmMemoryRememberInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "memory_remember", input as unknown as Record<string, unknown>);
  }
  async memory_remember(input: WmmMemoryRememberInput) {
    return this.memoryRemember(input);
  }

  // ── 13. memory_recall ─────────────────────────────────────────────────
  async memoryRecall(input: WmmMemoryRecallInput) {
    return executeTool(this.env, DEFAULT_ORIGIN, "memory_recall", input as unknown as Record<string, unknown>);
  }
  async memory_recall(input: WmmMemoryRecallInput) {
    return this.memoryRecall(input);
  }

  // ── 14. list_media_assets ─────────────────────────────────────────────
  async listMediaAssets(input: WmmListAssetsInput = {}) {
    return executeTool(this.env, DEFAULT_ORIGIN, "list_media_assets", input as unknown as Record<string, unknown>);
  }
  async list_media_assets(input: WmmListAssetsInput = {}) {
    return this.listMediaAssets(input);
  }
  async listAssets(limit = 25, kind?: string, workspaceId?: string) {
    return executeTool(this.env, DEFAULT_ORIGIN, "list_media_assets", { limit, kind, workspaceId });
  }
}

export { WmmRPC as WmmEntrypoint };