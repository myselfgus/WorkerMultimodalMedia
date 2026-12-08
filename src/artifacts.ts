import type { Env } from "./env";
import { GeminiMultimodalClient } from "./gemini-client";
import { buildMediaUrls, saveMediaAsset } from "./storage";

export const KUMO_GENUI_COMPONENTS = [
  "Surface",
  "Text",
  "Button",
  "Badge",
  "Banner",
  "Empty",
  "LayerCard",
  "Table",
  "CodeBlock",
  "Tabs",
  "Metric"
] as const;

export interface KumoUiElement {
  key: string;
  type: string;
  props: Record<string, unknown>;
  children?: string[];
  parentKey?: string | null;
  visible?: boolean;
  action?: { name: string; params?: Record<string, unknown> };
}

export interface KumoUiTree {
  root: string;
  elements: Record<string, KumoUiElement>;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function validateKumoUiTree(raw: unknown): KumoUiTree {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid Kumo UITree: must be an object");
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.root !== "string" || !obj.root) {
    throw new Error("Invalid Kumo UITree: missing root key");
  }
  if (!obj.elements || typeof obj.elements !== "object" || Array.isArray(obj.elements)) {
    throw new Error("Invalid Kumo UITree: missing elements map");
  }
  const allowed = new Set<string>(KUMO_GENUI_COMPONENTS);
  const elements: Record<string, KumoUiElement> = {};
  for (const [k, v] of Object.entries(obj.elements as Record<string, unknown>)) {
    if (!v || typeof v !== "object" || Array.isArray(v)) continue;
    const el = v as Record<string, unknown>;
    const type = typeof el.type === "string" && allowed.has(el.type) ? el.type : "Surface";
    const props = el.props && typeof el.props === "object" && !Array.isArray(el.props) ? (el.props as Record<string, unknown>) : {};
    const children = Array.isArray(el.children) ? el.children.filter((c): c is string => typeof c === "string") : undefined;
    elements[k] = {
      key: typeof el.key === "string" && el.key ? el.key : k,
      type,
      props,
      children,
      parentKey: typeof el.parentKey === "string" ? el.parentKey : null,
      visible: el.visible === false ? false : true
    };
  }
  if (!elements[obj.root]) {
    throw new Error("Invalid Kumo UITree: root key not found in elements");
  }
  return { root: obj.root, elements };
}

export function renderMermaidHtml(input: { title: string; diagramType: string; mermaidCode: string; explanation?: string }): string {
  return [
    "<!doctype html>",
    '<html lang="pt-BR" data-mode="dark"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>',
    "<title>" + escapeHtml(input.title) + " — WMM Mermaid Studio</title>",
    '<script type="module">import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";mermaid.initialize({startOnLoad:true,theme:"dark",securityLevel:"loose"});window.__mermaid=mermaid;</script>',
    "<style>:root{--bg:#090a0f;--surface:#12151f;--border:#23283b;--text:#f4f6fb;--muted:#9aa3b8;--accent:#6366f1}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif;min-height:100vh;display:flex;flex-direction:column}header{padding:16px 24px;border-bottom:1px solid var(--border);background:var(--surface);display:flex;justify-content:space-between;align-items:center}main{flex:1;display:grid;grid-template-columns:1.35fr 0.65fr;gap:20px;padding:24px}@media(max-width:960px){main{grid-template-columns:1fr}}.card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:24px;overflow:auto}textarea{width:100%;min-height:320px;background:#090a0f;color:#e2e8f0;border:1px solid var(--border);border-radius:10px;padding:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}button{background:var(--accent);color:#fff;border:none;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:500}</style></head><body>",
    "<header><div><strong>" + escapeHtml(input.title) + "</strong> <span style=\"font-size:12px;color:#22d3ee;margin-left:8px;\">[" + escapeHtml(input.diagramType) + "]</span></div><div style=\"display:flex;gap:8px;\"><button onclick=\"exportSvg()\">⬇ Exportar SVG</button><button onclick=\"window.print()\" style=\"background:#1e293b;\">🖨 Exportar PDF</button></div></header>",
    "<main>",
    '<section class="card" style="display:flex;align-items:center;justify-content:center;min-height:480px;"><pre class="mermaid" id="mermaid Stage">' + escapeHtml(input.mermaidCode) + "</pre></section>",
    '<aside class="card"><h3>Código-Fonte Mermaid (.mmd)</h3><textarea id="srcCode">' + escapeHtml(input.mermaidCode) + '</textarea><div style="margin-top:10px;display:flex;gap:8px;"><button onclick="rerender()">↻ Atualizar Diagrama</button></div>' + (input.explanation ? "<p style=\"font-size:13px;color:var(--muted);line-height:1.6;margin-top:16px;\">" + escapeHtml(input.explanation) + "</p>" : "") + "</aside>",
    "</main>",
    "<script>async function rerender(){const code=document.getElementById('srcCode').value;const stage=document.getElementById('mermaid Stage');stage.removeAttribute('data-processed');stage.textContent=code;if(window.__mermaid){await window.__mermaid.run({nodes:[stage]});}}function exportSvg(){const svg=document.querySelector('#mermaid\\ Stage svg');if(!svg)return;const blob=new Blob([svg.outerHTML],{type:'image/svg+xml'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='diagram.svg';a.click();}</script></body></html>"
  ].join("\n");
}

export function renderDocumentHtml(input: { title: string; subtitle?: string; markdown: string; audioUrl?: string }): string {
  const mdJson = JSON.stringify(input.markdown);
  return [
    "<!doctype html>",
    '<html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>',
    "<title>" + escapeHtml(input.title) + " — WMM Document & LaTeX Studio</title>",
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">',
    '<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>',
    '<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"></script>',
    '<script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>',
    "<style>:root{--bg:#090a0f;--paper:#12151f;--border:#23283b;--text:#f4f6fb;--muted:#9aa3b8;--accent:#6366f1}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:Georgia,ui-serif,serif;line-height:1.75}header{font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;padding:14px 24px;border-bottom:1px solid var(--border);background:var(--paper);display:flex;justify-content:space-between;align-items:center;position:sticky;top:0;z-index:10}.sheet{max-width:860px;margin:32px auto;background:var(--paper);border:1px solid var(--border);border-radius:18px;padding:48px 56px;box-shadow:0 24px 60px rgba(0,0,0,.45)}h1,h2,h3{font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;letter-spacing:-0.02em}code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#090a0f;border-radius:6px}pre{padding:14px;overflow-x:auto;border:1px solid var(--border)}table{width:100%;border-collapse:collapse;margin:18px 0;font-family:-apple-system,sans-serif;font-size:14px}th,td{border:1px solid var(--border);padding:10px 12px;text-align:left}th{background:#191e2e}button{background:var(--accent);color:#fff;border:none;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:500}@media print{body{background:#fff;color:#000}header{display:none}.sheet{box-shadow:none;border:none;margin:0;padding:0;background:#fff;color:#000}}</style></head><body>",
    "<header><div><strong>" + escapeHtml(input.title) + "</strong></div><div style=\"display:flex;gap:10px;align-items:center;\">" + (input.audioUrl ? '<audio src="' + input.audioUrl + '" controls style="height:34px;"></audio>' : "") + '<button onclick="window.print()">🖨 Exportar / Imprimir PDF</button></div></header>',
    '<article class="sheet"><div id="docContent"></div></article>',
    "<script>const rawMd=" + mdJson + ";window.addEventListener('DOMContentLoaded',()=>{const el=document.getElementById('docContent');el.innerHTML=window.marked?marked.parse(rawMd):rawMd;if(window.renderMathInElement){renderMathInElement(el,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}]});}});</script></body></html>"
  ].join("\n");
}

export function renderDataSheetHtml(input: {
  title: string;
  description?: string;
  columns: string[];
  rows: Array<Record<string, string | number>>;
  chartLabelKey?: string;
  chartValueKey?: string;
}): string {
  const dataJson = JSON.stringify(input);
  return [
    "<!doctype html>",
    '<html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>',
    "<title>" + escapeHtml(input.title) + " — WMM Data & Table Studio</title>",
    "<style>:root{--bg:#090a0f;--surface:#12151f;--border:#23283b;--text:#f4f6fb;--muted:#9aa3b8;--accent:#6366f1}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;padding:28px}.wrap{max-width:1200px;margin:0 auto;display:flex;flex-direction:column;gap:22px}.card{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:24px}table{width:100%;border-collapse:collapse;font-size:14px}th,td{border-bottom:1px solid var(--border);padding:11px 14px;text-align:left}th{color:#22d3ee;font-weight:600;background:#0d1018}tr:hover td{background:rgba(99,102,241,0.06)}.bar-row{display:flex;align-items:center;gap:12px;margin-bottom:10px}.bar-track{flex:1;height:22px;background:#090a0f;border-radius:6px;overflow:hidden}.bar-fill{height:100%;background:linear-gradient(90deg,#6366f1,#22d3ee);border-radius:6px}button{background:var(--accent);color:#fff;border:none;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:500}</style></head><body>",
    '<div class="wrap"><div class="card" style="display:flex;justify-content:space-between;align-items:center;"><div><h1 style="margin:0 0 4px;font-size:22px;">' + escapeHtml(input.title) + "</h1><div style=\"font-size:13px;color:var(--muted);\">" + escapeHtml(input.description || "Planilha & Visualização Kumo Data Table") + '</div></div><div style="display:flex;gap:8px;"><button onclick="exportCsv()">⬇ Exportar CSV</button><button onclick="exportJson()" style="background:#1e293b;">⬇ Exportar JSON</button></div></div>',
    '<div class="card" id="chartCard"></div>',
    '<div class="card" style="overflow-x:auto;"><table id="dataTable"></table></div></div>',
    "<script>const sheet=" + dataJson + ";const tbl=document.getElementById('dataTable');tbl.innerHTML='<thead><tr>'+sheet.columns.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+sheet.rows.map(r=>'<tr>'+sheet.columns.map(c=>'<td contenteditable=\"true\">'+(r[c]??'')+'</td>').join('')+'</tr>').join('')+'</tbody>';const lKey=sheet.chartLabelKey||sheet.columns[0];const vKey=sheet.chartValueKey||sheet.columns.find(c=>typeof sheet.rows[0]?.[c]==='number')||sheet.columns[1];const nums=sheet.rows.map(r=>Number(r[vKey])||0);const max=Math.max(...nums,1);document.getElementById('chartCard').innerHTML='<h3 style=\"margin:0 0 14px;font-size:15px;color:#9aa3b8;\">Gráfico Comparativo ('+vKey+')</h3>'+sheet.rows.map(r=>{const val=Number(r[vKey])||0;const pct=Math.max(4,Math.round((val/max)*100));return '<div class=\"bar-row\"><div style=\"width:180px;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;\">'+(r[lKey]??'')+'</div><div class=\"bar-track\"><div class=\"bar-fill\" style=\"width:'+pct+'%\"></div></div><div style=\"width:80px;text-align:right;font-family:monospace;font-size:13px;\">'+val+'</div></div>';}).join('');function exportCsv(){const lines=[sheet.columns.join(','),...sheet.rows.map(r=>sheet.columns.map(c=>JSON.stringify(r[c]??'')).join(','))];const b=new Blob([lines.join('\\n')],{type:'text/csv'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='sheet.csv';a.click();}function exportJson(){const b=new Blob([JSON.stringify(sheet,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='sheet.json';a.click();}</script></body></html>"
  ].join("\n");
}

export function renderKumoGenUiHtml(input: { title: string; tree: KumoUiTree }): string {
  const treeJson = JSON.stringify(input.tree);
  return [
    "<!doctype html>",
    '<html lang="pt-BR" data-mode="dark"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>',
    "<title>" + escapeHtml(input.title) + " — WMM Kumo GenUI Surface</title>",
    "<style>:root{--bg:#090a0f;--surface:#12151f;--border:#23283b;--text:#f4f6fb;--muted:#9aa3b8;--accent:#6366f1}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;padding:28px}.kumo-surface{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:20px;margin-bottom:14px;display:flex;flex-direction:column;gap:12px}.kumo-badge{display:inline-block;background:rgba(34,211,238,.15);color:#22d3ee;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;width:fit-content}.kumo-banner{background:rgba(99,102,241,.14);border-left:4px solid var(--accent);padding:12px 16px;border-radius:10px;font-size:14px}.kumo-btn{background:var(--accent);color:#fff;border:none;padding:9px 16px;border-radius:10px;font-weight:500;cursor:pointer;width:fit-content}.kumo-metric{background:#0d1018;border:1px solid var(--border);border-radius:12px;padding:16px}</style></head><body>",
    '<div style="max-width:1100px;margin:0 auto;"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;"><h1 style="margin:0;font-size:22px;">' + escapeHtml(input.title) + '</h1><span class="kumo-badge">@cloudflare/kumo/catalog UITree</span></div><div id="mount"></div></div>',
    "<script>const tree=" + treeJson + ";function renderNode(k){const el=tree.elements[k];if(!el||el.visible===false)return '';const kids=(el.children||[]).map(renderNode).join('');const p=el.props||{};const label=p.children||p.title||p.label||'';switch(el.type){case 'Badge':return '<span class=\"kumo-badge\">'+label+'</span>';case 'Banner':return '<div class=\"kumo-banner\"><strong>'+label+'</strong> '+(p.description||'')+'</div>';case 'Button':return '<button class=\"kumo-btn\">'+label+'</button>';case 'Metric':return '<div class=\"kumo-metric\"><div style=\"font-size:12px;color:#9aa3b8;\">'+(p.label||label)+'</div><div style=\"font-size:26px;font-weight:700;margin-top:4px;\">'+(p.value||'')+'</div></div>';case 'CodeBlock':return '<pre style=\"background:#090a0f;padding:14px;border-radius:10px;border:1px solid #23283b;overflow-x:auto;\"><code>'+(p.code||label)+'</code></pre>';case 'Text':return '<div style=\"font-size:15px;line-height:1.6;\">'+label+'</div>';default:return '<div class=\"kumo-surface\">'+(p.title?'<h3 style=\"margin:0;font-size:17px;\">'+p.title+'</h3>':'')+kids+'</div>';}}document.getElementById('mount').innerHTML=renderNode(tree.root);</script></body></html>"
  ].join("\n");
}

export async function createMermaidArtifact(
  env: Env,
  origin: string,
  input: {
    title?: string;
    promptOrCode: string;
    diagramType?: string;
    workspaceId?: string;
  }
) {
  const client = await GeminiMultimodalClient.fromEnv(env);
  let mermaidCode = input.promptOrCode.trim();
  let diagramType = input.diagramType || "flowchart";
  let title = input.title || "Diagrama Mermaid";
  let explanation = "";

  const looksLikeMermaid = /^(flowchart|graph|sequenceDiagram|erDiagram|stateDiagram|gantt|pie|mindmap|timeline|classDiagram|gitGraph|C4Context|sankey|xychart|architecture)/i.test(mermaidCode);
  if (!looksLikeMermaid) {
    const gen = await client.generateMermaidFromPrompt(mermaidCode, input.diagramType);
    mermaidCode = gen.mermaidCode;
    diagramType = gen.diagramType || diagramType;
    title = input.title || gen.title || title;
    explanation = gen.explanation || "";
  }

  const html = renderMermaidHtml({ title, diagramType, mermaidCode, explanation });
  const asset = await saveMediaAsset(env, {
    kind: "mermaid",
    title,
    ext: "html",
    mimeType: "text/html; charset=utf-8",
    bytes: html,
    workspaceId: input.workspaceId,
    model: "gemini-3.8-flash + mermaid-v11",
    extra: { diagramType, mermaidCode, explanation }
  });
  return { ...buildMediaUrls(origin, asset), diagramType, mermaidCode, explanation };
}

export async function createDocumentArtifact(
  env: Env,
  origin: string,
  input: {
    title?: string;
    topicOrMarkdown: string;
    generateFromPrompt?: boolean;
    withAudioNarration?: boolean;
    voiceName?: string;
    languageCode?: string;
    workspaceId?: string;
  }
) {
  const client = await GeminiMultimodalClient.fromEnv(env);
  let markdown = input.topicOrMarkdown.trim();
  let title = input.title || "Documento WMM Studio";

  if (input.generateFromPrompt) {
    const docGen = await client.generateDocumentFromPrompt(markdown, input.languageCode || "pt-BR");
    markdown = docGen.markdown;
    title = input.title || docGen.title || title;
  }

  let audioUrl: string | undefined;
  let audioQuicktimeCommand: string | undefined;
  if (input.withAudioNarration) {
    const tts = await client.synthesizeSpeech({
      text: markdown.slice(0, 4500),
      voiceName: input.voiceName || "Charon",
      languageCode: input.languageCode || "pt-BR",
      rewriteForSpeech: true
    });
    const savedAudio = await saveMediaAsset(env, {
      kind: "audio",
      title: title + " (Narração)",
      ext: "wav",
      mimeType: "audio/wav",
      bytes: tts.wavBytes,
      workspaceId: input.workspaceId,
      model: tts.model,
      voiceName: tts.voiceName,
      durationSeconds: tts.durationSecondsEstimate
    });
    const audioUrls = buildMediaUrls(origin, savedAudio);
    audioUrl = audioUrls.mediaUrl;
    audioQuicktimeCommand = audioUrls.quicktimeCommand;
  }

  const html = renderDocumentHtml({ title, markdown, audioUrl });
  const asset = await saveMediaAsset(env, {
    kind: "document",
    title,
    ext: "html",
    mimeType: "text/html; charset=utf-8",
    bytes: html,
    workspaceId: input.workspaceId,
    model: "gemini-3.8-flash + katex",
    extra: { markdown, audioUrl, audioQuicktimeCommand }
  });
  return { ...buildMediaUrls(origin, asset), markdown, audioUrl, audioQuicktimeCommand };
}

export async function createDataSheetArtifact(
  env: Env,
  origin: string,
  input: {
    title?: string;
    promptOrJson: string;
    columns?: string[];
    rows?: Array<Record<string, string | number>>;
    workspaceId?: string;
  }
) {
  const client = await GeminiMultimodalClient.fromEnv(env);
  let title = input.title || "Tabela de Dados";
  let description = "";
  let columns = input.columns || [];
  let rows = input.rows || [];

  if (!columns.length || !rows.length) {
    const generated = await client.generateDataSheetFromPrompt(input.promptOrJson);
    title = input.title || generated.title || title;
    description = generated.description || "";
    columns = generated.columns;
    rows = generated.rows;
  }

  const html = renderDataSheetHtml({ title, description, columns, rows });
  const asset = await saveMediaAsset(env, {
    kind: "sheet",
    title,
    ext: "html",
    mimeType: "text/html; charset=utf-8",
    bytes: html,
    workspaceId: input.workspaceId,
    model: "gemini-3.8-flash + kumo-table",
    extra: { description, columns, rowCount: rows.length, rows }
  });
  return { ...buildMediaUrls(origin, asset), columns, rows };
}

export async function createGenUiArtifact(
  env: Env,
  origin: string,
  input: {
    title?: string;
    prompt: string;
    tree?: KumoUiTree;
    workspaceId?: string;
  }
) {
  const client = await GeminiMultimodalClient.fromEnv(env);
  let tree: KumoUiTree;
  let title = input.title || "Superfície GenUI Kumo";
  if (input.tree) {
    tree = validateKumoUiTree(input.tree);
  } else {
    const gen = await client.generateKumoUiTree(input.prompt);
    title = input.title || gen.title || title;
    tree = validateKumoUiTree(gen.tree);
  }
  const html = renderKumoGenUiHtml({ title, tree });
  const asset = await saveMediaAsset(env, {
    kind: "genui",
    title,
    ext: "html",
    mimeType: "text/html; charset=utf-8",
    bytes: html,
    workspaceId: input.workspaceId,
    model: "gemini-3.8-flash + @cloudflare/kumo/catalog",
    extra: { tree }
  });
  return { ...buildMediaUrls(origin, asset), tree };
}