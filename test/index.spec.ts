import { describe, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {},
  DurableObject: class {},
  WorkflowEntrypoint: class {}
}));
import { renderDataSheetHtml, renderDocumentHtml, renderMermaidHtml, validateKumoUiTree } from "../src/artifacts";
import { ensureWavHeader } from "../src/gemini-client";
import { TOOLS } from "../src/mcp";
import { buildOmniRequestBody, findVideoItem, normalizeOmniDuration, omniInteractionsUrl } from "../src/omni-video";
import { WmmEntrypoint, WmmRPC } from "../src/rpc";

describe("WMM Agentic Office & Multimodal Studio", () => {
  it("exposes all 15 multimodal, office, workspace and memory MCP tools", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names.length).toBe(15);
    expect(names).toContain("list_voices_and_models");
    expect(names).toContain("rewrite_for_tts");
    expect(names).toContain("generate_speech");
    expect(names).toContain("generate_image");
    expect(names).toContain("generate_video");
    expect(names).toContain("generate_omni_video");
    expect(names).toContain("generate_presentation");
    expect(names).toContain("create_mermaid_diagram");
    expect(names).toContain("create_document");
    expect(names).toContain("create_data_table");
    expect(names).toContain("generate_ui_surface");
    expect(names).toContain("workspace_state");
    expect(names).toContain("memory_remember");
    expect(names).toContain("memory_recall");
    expect(names).toContain("list_media_assets");
  });

  it("exposes all 15 tools on WmmRPC / WmmEntrypoint (both snake_case and camelCase)", () => {
    expect(WmmEntrypoint).toBe(WmmRPC);
    const proto = WmmRPC.prototype as unknown as Record<string, unknown>;
    for (const tool of TOOLS) {
      expect(typeof proto[tool.name]).toBe("function");
    }
    const camelMethods = [
      "health",
      "listTools",
      "callTool",
      "listVoicesAndModels",
      "rewriteForTts",
      "generateSpeech",
      "generateImage",
      "generateVideo",
      "generateOmniVideo",
      "generatePresentation",
      "createMermaidDiagram",
      "createDocument",
      "createDataTable",
      "generateUiSurface",
      "workspaceState",
      "memoryRemember",
      "memoryRecall",
      "listMediaAssets",
      "listAssets"
    ];
    for (const m of camelMethods) {
      expect(typeof proto[m]).toBe("function");
    }
  });

  it("builds the Gemini Omni request in the Vertex AI Interactions format", () => {
    const body = buildOmniRequestBody({ prompt: "Uma bola de gude numa pista" });
    expect(body).toEqual({
      model: "gemini-omni-1.2-flash",
      background: true,
      input: [{ type: "text", text: "Uma bola de gude numa pista" }],
      response_format: [{ type: "video", delivery: "inline", duration: "10s" }],
      generation_config: { video_config: { task: "text_to_video" } }
    });
    const portrait = buildOmniRequestBody({ prompt: "x", durationSeconds: 99, aspectRatio: "9:16", model: "models/gemini-omni-1.2-flash" }) as any;
    expect(portrait.model).toBe("gemini-omni-1.2-flash");
    expect(portrait.response_format).toEqual([{ type: "video", delivery: "inline", duration: "15s", aspect_ratio: "9:16" }]);
    expect(normalizeOmniDuration("7s")).toBe(7);
    expect(normalizeOmniDuration(1)).toBe(3);
    expect(omniInteractionsUrl("https://aiplatform.googleapis.com/", "zerozero44")).toBe(
      "https://aiplatform.googleapis.com/v1beta1/projects/zerozero44/locations/global/interactions"
    );
  });

  it("finds the video item in the REST steps of an interaction", () => {
    const raw = {
      id: "v1_abc",
      status: "completed",
      steps: [
        { type: "user_input", content: [{ type: "text", text: "prompt" }] },
        { type: "thought", content: [] },
        { type: "model_output", content: [{ type: "video", mime_type: "video/mp4", data: "AAAA" }] }
      ]
    };
    const item = findVideoItem(raw);
    expect(item?.data).toBe("AAAA");
    expect(item?.mime_type).toBe("video/mp4");
    expect(findVideoItem({ steps: [{ type: "model_output", content: [{ type: "text", text: "no video" }] }] })).toBeUndefined();
  });

  it("wraps raw PCM bytes with a valid 44-byte RIFF WAVE header", () => {
    const pcm = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
    const wav = ensureWavHeader(pcm, 24000, 1, 16);
    expect(wav.byteLength).toBe(44 + pcm.byteLength);
    const magic = String.fromCharCode(wav[0]!, wav[1]!, wav[2]!, wav[3]!);
    expect(magic).toBe("RIFF");
  });

  it("validates a @cloudflare/kumo/catalog compatible UITree", () => {
    const tree = validateKumoUiTree({
      root: "root",
      elements: {
        root: { key: "root", type: "Surface", props: { title: "Painel" }, children: ["m1"] },
        m1: { key: "m1", type: "Metric", props: { label: "Projetos", value: 14 }, parentKey: "root" }
      }
    });
    expect(tree.root).toBe("root");
    expect(tree.elements.m1?.type).toBe("Metric");
  });

  it("renders Mermaid, Document+KaTeX and DataSheet HTML views cleanly", () => {
    const mHtml = renderMermaidHtml({ title: "Fluxo", diagramType: "flowchart", mermaidCode: "flowchart LR\nA-->B" });
    expect(mHtml).toContain("mermaid");
    const dHtml = renderDocumentHtml({ title: "Relatório", markdown: "# Título\n$$E=mc^2$$" });
    expect(dHtml).toContain("katex");
    const sHtml = renderDataSheetHtml({ title: "Dados", columns: ["Item", "Valor"], rows: [{ Item: "A", Valor: 10 }] });
    expect(sHtml).toContain("exportCsv");
  });
});