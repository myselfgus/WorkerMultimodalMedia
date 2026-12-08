import type { Env } from "./env";
import { executeTool, handleMcp, TOOLS } from "./mcp";
import { WmmEntrypoint, WmmRPC, type WmmApi } from "./rpc";
import { buildMediaUrls, getMediaAssetById, listMediaAssets } from "./storage";
import { StudioAgent } from "./studio-agent";
import { renderStudioAppHtml } from "./studio-ui";
import { StudioWorkflow } from "./workflow";

export { StudioAgent, StudioWorkflow, WmmRPC, WmmEntrypoint, type WmmApi };

function renderPlayerHtml(asset: ReturnType<typeof buildMediaUrls>): string {
  if (["presentation", "document", "mermaid", "sheet", "genui"].includes(asset.kind)) {
    return '<!doctype html><html><head><meta http-equiv="refresh" content="0; url=' + asset.mediaUrl + '" /></head><body>Redirecionando...</body></html>';
  }
  const mediaTag = asset.kind === "video"
    ? '<video src="' + asset.mediaUrl + '" controls autoplay style="width:100%;border-radius:12px;margin-bottom:20px;"></video>'
    : asset.kind === "image"
    ? '<img src="' + asset.mediaUrl + '" alt="' + asset.title + '" style="width:100%;border-radius:12px;margin-bottom:20px;" />'
    : '<audio src="' + asset.mediaUrl + '" controls autoplay style="width:100%;margin-bottom:20px;"></audio>';
  return [
    "<!doctype html>",
    '<html lang="pt-BR"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />',
    "<title>" + asset.title + " — WMM Player</title>",
    "<style>body{margin:0;min-height:100vh;background:#090a0f;color:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px}.card{max-width:720px;width:100%;background:#12151f;border:1px solid #23283b;border-radius:20px;padding:32px;box-shadow:0 20px 50px rgba(0,0,0,.5)}.badge{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#22d3ee;font-weight:600}h1{margin:8px 0 4px;font-size:24px}.meta{font-size:13px;color:#9aa3b8;margin-bottom:24px}pre{background:#090a0f;border:1px solid #23283b;padding:14px;border-radius:10px;font-size:12px;color:#cbd5e1;overflow-x:auto;white-space:pre-wrap;word-break:break-word}.btn{display:inline-block;background:#6366f1;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;font-size:14px;font-weight:550;margin-right:10px}</style></head><body>",
    '<div class="card">',
    '<div class="badge">' + asset.kind.toUpperCase() + " • " + (asset.model || "Gemini Multimodal") + "</div>",
    "<h1>" + asset.title + "</h1>",
    '<div class="meta">Criado em ' + asset.createdAt + (asset.durationSeconds ? " • " + asset.durationSeconds + "s" : "") + (asset.voiceName ? " • Voz: " + asset.voiceName : "") + "</div>",
    mediaTag,
    '<div style="margin-bottom:20px;"><a class="btn" href="' + asset.mediaUrl + '" download>⬇ Baixar Arquivo</a></div>',
    '<div style="font-size:12px;color:#9aa3b8;margin-bottom:6px;">Comando para tocar no QuickTime Player (macOS):</div>',
    "<pre>" + asset.quicktimeCommand + "</pre>",
    "</div></body></html>"
  ].join("\n");
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, origin } = url;

    if (pathname === "/mcp" || pathname.startsWith("/mcp/")) {
      return handleMcp(request, env);
    }

    if (pathname === "/api/health") {
      return Response.json({
        ok: true,
        service: "wmm",
        version: "0.2.1",
        name: "WMM — Agentic Office & Multimodal Studio",
        mcpEndpoint: origin + "/mcp",
        rpcEntrypoints: ["WmmRPC", "WmmEntrypoint"],
        toolCount: TOOLS.length,
        tools: TOOLS.map((t) => t.name)
      });
    }

    if (pathname.startsWith("/media/")) {
      const key = decodeURIComponent(pathname.slice("/media/".length));
      const obj = await env.BUCKET.get(key);
      if (!obj) return new Response("Media not found", { status: 404 });
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("etag", obj.httpEtag);
      headers.set("access-control-allow-origin", "*");
      headers.set("accept-ranges", "bytes");
      if (!headers.has("content-type")) {
        if (key.endsWith(".wav")) headers.set("content-type", "audio/wav");
        else if (key.endsWith(".mp4")) headers.set("content-type", "video/mp4");
        else if (key.endsWith(".html")) headers.set("content-type", "text/html; charset=utf-8");
        else if (key.endsWith(".jpg") || key.endsWith(".jpeg")) headers.set("content-type", "image/jpeg");
        else if (key.endsWith(".png")) headers.set("content-type", "image/png");
      }
      return new Response(obj.body, { headers });
    }

    const playerMatch = pathname.match(/^\/player\/([^/]+)$/);
    if (playerMatch) {
      const id = decodeURIComponent(playerMatch[1]!);
      const asset = await getMediaAssetById(env, id);
      if (!asset) return new Response("Asset not found", { status: 404 });
      return new Response(renderPlayerHtml(buildMediaUrls(origin, asset)), {
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }

    if (pathname === "/api/assets" && request.method === "GET") {
      const kind = url.searchParams.get("kind") || undefined;
      return Response.json(await executeTool(env, origin, "list_media_assets", { kind }));
    }
    if (pathname === "/api/tts" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return Response.json(await executeTool(env, origin, "generate_speech", body));
    }
    if (pathname === "/api/presentation" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return Response.json(await executeTool(env, origin, "generate_presentation", body));
    }
    if (pathname === "/api/mermaid" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return Response.json(await executeTool(env, origin, "create_mermaid_diagram", body));
    }
    if (pathname === "/api/document" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return Response.json(await executeTool(env, origin, "create_document", body));
    }
    if (pathname === "/api/sheet" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return Response.json(await executeTool(env, origin, "create_data_table", body));
    }
    if (pathname === "/api/genui" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      return Response.json(await executeTool(env, origin, "generate_ui_surface", body));
    }
    if (pathname === "/api/workspace" && request.method === "GET") {
      const workspaceId = url.searchParams.get("id") || "default";
      return Response.json(await executeTool(env, origin, "workspace_state", { workspaceId, action: "get" }));
    }
    if (pathname === "/api/rpc" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { tool?: string; args?: Record<string, unknown> };
      if (!body.tool) return Response.json({ error: "Missing tool name" }, { status: 400 });
      return Response.json(await executeTool(env, origin, body.tool, body.args ?? {}));
    }

    const accept = request.headers.get("accept") || "";
    if (pathname === "/" && (accept.includes("text/html") || !accept.includes("application/json"))) {
      return new Response(renderStudioAppHtml(origin), {
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }

    const assets = await listMediaAssets(env, { limit: 15 });
    return Response.json({
      ok: true,
      service: "wmm",
      version: "0.2.1",
      name: "WMM — Agentic Office & Multimodal Studio",
      studioUi: origin + "/",
      mcp: origin + "/mcp",
      rpcEntrypoints: ["WmmRPC", "WmmEntrypoint"],
      health: origin + "/api/health",
      tools: TOOLS.map((t) => t.name),
      recentAssets: assets.map((a) => buildMediaUrls(origin, a))
    });
  }
} satisfies ExportedHandler<Env>;