import { type Env, resolveSecret } from "./env";

export const STUDIO_VOICES = [
  { name: "Charon", style: "Informative, clear, knowledgeable" },
  { name: "Kore", style: "Firm, authoritative, confident" },
  { name: "Aoede", style: "Breezy, friendly, conversational" },
  { name: "Puck", style: "Upbeat, lively, energetic" },
  { name: "Sulafat", style: "Warm, gentle, storytelling" },
  { name: "Schedar", style: "Even, clear, documentary" },
  { name: "Fenrir", style: "Excitable, dynamic" },
  { name: "Leda", style: "Youthful, casual" },
  { name: "Orus", style: "Mature, steady" },
  { name: "Zephyr", style: "Bright, articulate" }
] as const;

export const SUPPORTED_MODELS = {
  tts: [
    "gemini-3.8-flash-tts",
    "gemini-3.8-flash-lite-tts",
    "gemini-3.1-flash-tts-preview",
    "gemini-2.5-flash-preview-tts",
    "gemini-2.5-pro-preview-tts"
  ],
  image: [
    "gemini-3.1-flash-image",
    "gemini-3-pro-image",
    "gemini-3.1-flash-lite-image",
    "gemini-2.5-flash-image"
  ],
  video: [
    "gemini-omni-1.2-flash",
    "veo-3.1-fast-generate-preview",
    "veo-3.1-generate-preview",
    "veo-3.1-lite-generate-preview"
  ],
  text: [
    "gemini-3.8-flash",
    "gemini-3.1-pro-preview",
    "gemini-3.1-flash-lite"
  ]
} as const;

export interface SpeakerConfig {
  speaker: string;
  voiceName: string;
}

export interface TtsInput {
  text: string;
  model?: string;
  voiceName?: string;
  languageCode?: string;
  style?: string;
  rewriteForSpeech?: boolean;
  speakers?: SpeakerConfig[];
}

export interface TtsResult {
  wavBytes: Uint8Array;
  spokenScript: string;
  model: string;
  voiceName: string;
  languageCode: string;
  durationSecondsEstimate: number;
}

export function ensureWavHeader(rawBytes: Uint8Array, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Uint8Array {
  if (
    rawBytes.byteLength >= 12 &&
    rawBytes[0] === 0x52 &&
    rawBytes[1] === 0x49 &&
    rawBytes[2] === 0x46 &&
    rawBytes[3] === 0x46
  ) {
    return rawBytes;
  }

  const blockAlign = (numChannels * bitsPerSample) >> 3;
  const byteRate = sampleRate * blockAlign;
  const dataSize = rawBytes.byteLength;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  new Uint8Array(buffer, 44).set(rawBytes);
  return new Uint8Array(buffer);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

let cachedOAuthToken: { token: string; expiresAt: number; email: string } | null = null;

export async function getGoogleOAuthToken(saJson: string): Promise<string> {
  const sa = typeof saJson === "string" ? JSON.parse(saJson) : saJson;
  if (!sa.client_email || !sa.private_key) throw new Error("Invalid service account JSON");
  if (cachedOAuthToken && cachedOAuthToken.email === sa.client_email && cachedOAuthToken.expiresAt > Date.now() + 60_000) {
    return cachedOAuthToken.token;
  }

  const pem = sa.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s/g, "");
  const binaryDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));

  const key = await crypto.subtle.importKey(
    "pkcs8",
    binaryDer.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const now = Math.floor(Date.now() / 1000);
  const enc = new TextEncoder();
  const toB64Url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  const header = toB64Url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payload = toB64Url(enc.encode(JSON.stringify({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now,
  })));

  const signInput = enc.encode(header + "." + payload);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, signInput);
  const jwt = header + "." + payload + "." + toB64Url(new Uint8Array(sig));

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error("oauth.token HTTP " + res.status + ": " + t.slice(0, 300));
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedOAuthToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 120) * 1000,
    email: sa.client_email,
  };
  return cachedOAuthToken.token;
}

export class GeminiMultimodalClient {
  private readonly apiKey?: string;
  private readonly serviceAccount?: string;
  private readonly projectId: string;
  private readonly baseUrl: string;

  constructor(
    credential: string,
    baseUrl = "https://aiplatform.googleapis.com",
    opts?: { serviceAccount?: string; projectId?: string },
  ) {
    const trimmed = credential.trim();
    if (opts?.serviceAccount || trimmed.startsWith("{")) {
      this.serviceAccount = opts?.serviceAccount || trimmed;
    } else {
      this.apiKey = trimmed;
    }
    this.projectId = opts?.projectId || "zerozero44";
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  static async fromEnv(env: Env): Promise<GeminiMultimodalClient> {
    const sa = await resolveSecret(env.GCP_SERVICE_ACCOUNT);
    const key = await resolveSecret(env.GEMINI_API_KEY);
    if (!sa && !key) {
      throw new Error("Missing GCP_SERVICE_ACCOUNT or GEMINI_API_KEY binding");
    }
    return new GeminiMultimodalClient(
      sa || key || "",
      env.GEMINI_API_BASE || "https://aiplatform.googleapis.com",
      {
        serviceAccount: sa,
        projectId: env.GCP_PROJECT_ID || "zerozero44",
      },
    );
  }

  private get isVertex(): boolean {
    return Boolean(this.serviceAccount || this.baseUrl.includes("aiplatform.googleapis.com"));
  }

  private async authHeaders(): Promise<Record<string, string>> {
    if (this.serviceAccount) {
      const token = await getGoogleOAuthToken(this.serviceAccount);
      return { Authorization: "Bearer " + token };
    }
    if (this.apiKey) {
      if (this.apiKey.startsWith("{")) {
        const token = await getGoogleOAuthToken(this.apiKey);
        return { Authorization: "Bearer " + token };
      }
      return { "x-goog-api-key": this.apiKey };
    }
    return {};
  }

  private modelEndpoint(model: string, action: string): string {
    const cleanModel = model.replace(/^models\//, "");
    if (this.isVertex) {
      return this.baseUrl + "/v1beta1/projects/" + this.projectId + "/locations/global/publishers/google/models/" + cleanModel + ":" + action;
    }
    return this.baseUrl + "/v1beta/models/" + cleanModel + ":" + action + (this.apiKey ? "?key=" + this.apiKey : "");
  }

  async rewriteToVerbatimSpeech(rawText: string, languageCode = "pt-BR", textModel = "gemini-3.8-flash"): Promise<string> {
    const prompt = `Você é um especialista em roteirização de voz para o modelo Gemini 3.8 Flash TTS (${languageCode}).
Transforme o texto abaixo em um roteiro falado VERBATIM natural, fluido e pronto para ser lido em voz alta.

Regras estritas:
1. Retorne APENAS as palavras que serão lidas em voz alta, sem introduções como "Aqui está o roteiro" e sem markdown (sem asteriscos, hashtags, tabelas ou blocos de código).
2. Adapte siglas técnicas, números ou caminhos de código para leitura natural e fluida no idioma ${languageCode}.
3. Use pontuação natural (vírgulas, reticências "...") e insira tags vocais pontuais em inglês entre colchetes angulares apenas quando enriquecerem a respiração: <short pause>, <long pause>, <breath>.
4. Mantenha todo o conteúdo informativo essencial do texto original com clareza didática e ritmo agradável.

Texto original:
${rawText}`;

    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint(textModel, "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 8192
        }
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Gemini text rewrite failed (${res.status}): ${errText.slice(0, 400)}`);
    }

    const data = (await res.json()) as any;
    const out = data?.candidates?.[0]?.content?.parts
      ?.map((p: any) => p.text || "")
      .join("")
      .trim();

    return out || rawText;
  }

  async synthesizeSpeech(input: TtsInput): Promise<TtsResult> {
    const model = input.model || "gemini-3.8-flash-tts";
    const voiceName = input.voiceName || "Charon";
    const languageCode = input.languageCode || "pt-BR";

    let spokenScript = input.text.trim();
    if (input.rewriteForSpeech) {
      spokenScript = await this.rewriteToVerbatimSpeech(spokenScript, languageCode).catch(() => spokenScript);
    }

    const promptText = input.style
      ? `[${input.style}] ${spokenScript}`
      : spokenScript;

    const speechConfig: Record<string, unknown> = {
      languageCode
    };

    if (input.speakers && input.speakers.length === 2) {
      speechConfig.multiSpeakerVoiceConfig = {
        speakerVoiceConfigs: input.speakers.map((s) => ({
          speaker: s.speaker,
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: s.voiceName }
          }
        }))
      };
    } else {
      speechConfig.voiceConfig = {
        prebuiltVoiceConfig: { voiceName }
      };
    }

    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint(model, "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: promptText }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Gemini TTS (${model}) HTTP ${res.status}: ${errBody.slice(0, 400)}`);
    }

    const data = (await res.json()) as any;
    const inlineData = data?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
    if (!inlineData?.data) {
      throw new Error(`Gemini TTS (${model}) returned no audio data`);
    }

    const rawAudio = base64ToUint8Array(inlineData.data);
    const wavBytes = ensureWavHeader(rawAudio, 24000, 1, 16);
    const durationSecondsEstimate = Math.round(((wavBytes.byteLength - 44) / (24000 * 2)) * 10) / 10;

    return {
      wavBytes,
      spokenScript,
      model,
      voiceName,
      languageCode,
      durationSecondsEstimate
    };
  }

  async generateImage(input: { prompt: string; model?: string; aspectRatio?: string }): Promise<{
    bytes: Uint8Array;
    mimeType: string;
    model: string;
  }> {
    const model = input.model || "gemini-3.1-flash-image";
    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint(model, "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: input.prompt }] }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"]
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Gemini Image (${model}) HTTP ${res.status}: ${errBody.slice(0, 400)}`);
    }

    const data = (await res.json()) as any;
    const part = data?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData);
    if (!part?.inlineData?.data) {
      throw new Error(`Gemini Image (${model}) returned no inlineData image`);
    }

    return {
      bytes: base64ToUint8Array(part.inlineData.data),
      mimeType: part.inlineData.mimeType || "image/jpeg",
      model
    };
  }

  async startVideoGeneration(input: {
    prompt: string;
    model?: string;
    aspectRatio?: "16:9" | "9:16";
    durationSeconds?: number;
  }): Promise<{ operationName: string; model: string; raw: unknown }> {
    const model = input.model || "veo-3.1-fast-generate-preview";
    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint(model, "predictLongRunning"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        instances: [{ prompt: input.prompt }],
        parameters: {
          aspectRatio: input.aspectRatio || "16:9",
          ...(input.durationSeconds ? { durationSeconds: input.durationSeconds } : {})
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Veo Video (${model}) HTTP ${res.status}: ${errBody.slice(0, 400)}`);
    }

    const raw = (await res.json()) as any;
    return {
      operationName: raw.name || "",
      model,
      raw
    };
  }

  async getVideoOperation(operationName: string): Promise<{
    done: boolean;
    videoUri?: string;
    videoBytes?: Uint8Array;
    mimeType?: string;
    raw: unknown;
  }> {
    const cleanOp = operationName.replace(/^\/+/, "");
    const headers = await this.authHeaders();
    const pollUrl = this.isVertex
      ? `${this.baseUrl}/v1beta1/${cleanOp}`
      : `${this.baseUrl}/v1beta/${cleanOp}${this.apiKey ? "?key=" + this.apiKey : ""}`;
    const res = await fetch(pollUrl, { headers });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Veo operation poll HTTP ${res.status}: ${errBody.slice(0, 400)}`);
    }
    const raw = (await res.json()) as any;
    if (!raw.done) {
      return { done: false, raw };
    }

    const sample =
      raw?.response?.generateVideoResponse?.generatedSamples?.[0]?.video ||
      raw?.response?.videos?.[0];

    if (sample?.bytesBase64Encoded) {
      return {
        done: true,
        videoBytes: base64ToUint8Array(sample.bytesBase64Encoded),
        mimeType: sample.mimeType || "video/mp4",
        raw
      };
    }

    if (sample?.uri) {
      const vRes = await fetch(sample.uri, { headers });
      if (vRes.ok) {
        const buf = new Uint8Array(await vRes.arrayBuffer());
        return {
          done: true,
          videoUri: sample.uri,
          videoBytes: buf,
          mimeType: sample.mimeType || "video/mp4",
          raw
        };
      }
      return { done: true, videoUri: sample.uri, raw };
    }

    return { done: true, raw };
  }

  async planPresentation(input: {
    topicOrContent: string;
    slideCount?: number;
    languageCode?: string;
    audience?: string;
  }): Promise<{
    title: string;
    subtitle: string;
    slides: Array<{
      index: number;
      title: string;
      bullets: string[];
      narration: string;
      imagePrompt: string;
    }>;
  }> {
    const count = Math.min(Math.max(input.slideCount ?? 4, 1), 10);
    const lang = input.languageCode || "pt-BR";
    const prompt = `Crie uma apresentação estruturada de exatamente ${count} slides em ${lang} sobre o tema/conteúdo abaixo.
Para cada slide, forneça:
- "index": número do slide (1 a ${count})
- "title": título curto e impactante
- "bullets": 3 a 4 tópicos objetivos para exibição visual no slide
- "narration": texto falado natural (verbatim speech, sem markdown, com ritmo de apresentador e tags <short pause> se útil) que será narrado pelo Gemini 3.8 Flash TTS para este slide
- "imagePrompt": prompt visual detalhado em inglês para gerar uma ilustração moderna e elegante para o slide (sem texto na imagem)

Retorne APENAS JSON válido no formato:
{
  "title": "...",
  "subtitle": "...",
  "slides": [
    { "index": 1, "title": "...", "bullets": ["..."], "narration": "...", "imagePrompt": "..." }
  ]
}

Tema/Conteúdo:
${input.topicOrContent}`;

    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint("gemini-3.8-flash", "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: "application/json"
        }
      })
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Presentation planning failed (${res.status}): ${errBody.slice(0, 400)}`);
    }

    const data = (await res.json()) as any;
    const rawJson = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "{}";
    return JSON.parse(rawJson);
  }

  async generateMermaidFromPrompt(prompt: string, preferredType?: string): Promise<{
    title: string;
    diagramType: string;
    mermaidCode: string;
    explanation: string;
  }> {
    const sys = "Você é um arquiteto especialista em diagramas estruturais Mermaid v11 (flowchart, sequenceDiagram, erDiagram, stateDiagram-v2, gantt, mindmap, timeline, classDiagram, C4Context). Gere APENAS JSON válido com { \"title\": string, \"diagramType\": string, \"mermaidCode\": string, \"explanation\": string }. O campo mermaidCode deve conter código Mermaid limpo e sintaticamente válido, sem blocos markdown ```.";
    const userPrompt = (preferredType ? "Tipo preferido: " + preferredType + ".\n" : "") + "Solicitação:\n" + prompt;
    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint("gemini-3.8-flash", "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: sys + "\n\n" + userPrompt }] }],
        generationConfig: { temperature: 0.3, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) throw new Error("Mermaid generation failed: HTTP " + res.status);
    const data = (await res.json()) as any;
    const raw = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "{}";
    return JSON.parse(raw);
  }

  async generateDocumentFromPrompt(prompt: string, languageCode = "pt-BR"): Promise<{
    title: string;
    markdown: string;
  }> {
    const sys = "Você é um autor científico, clínico e executivo em " + languageCode + ". Redija um documento completo, bem estruturado em Markdown com seções claras, tabelas quando útil e equações matemáticas em LaTeX ($...$ ou $$...$$) quando aplicável. Retorne APENAS JSON válido no formato { \"title\": string, \"markdown\": string }.";
    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint("gemini-3.8-flash", "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: sys + "\n\nTema/Pedido:\n" + prompt }] }],
        generationConfig: { temperature: 0.4, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) throw new Error("Document generation failed: HTTP " + res.status);
    const data = (await res.json()) as any;
    const raw = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "{}";
    return JSON.parse(raw);
  }

  async generateDataSheetFromPrompt(prompt: string): Promise<{
    title: string;
    description: string;
    columns: string[];
    rows: Array<Record<string, string | number>>;
  }> {
    const sys = "Gere uma planilha/tabela de dados estruturada em JSON válido no formato { \"title\": string, \"description\": string, \"columns\": string[], \"rows\": Array<Record<string, string | number>> }. Inclua pelo menos uma coluna numérica para visualização em gráfico.";
    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint("gemini-3.8-flash", "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: sys + "\n\nDados/Tema:\n" + prompt }] }],
        generationConfig: { temperature: 0.3, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) throw new Error("DataSheet generation failed: HTTP " + res.status);
    const data = (await res.json()) as any;
    const raw = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "{}";
    return JSON.parse(raw);
  }

  async generateKumoUiTree(prompt: string): Promise<{
    title: string;
    tree: { root: string; elements: Record<string, any> };
  }> {
    const sys = `Você gera árvores JSON-UI compatíveis com @cloudflare/kumo/catalog (UITree).
Componentes permitidos em type: Surface, Text, Button, Badge, Banner, Empty, LayerCard, Table, CodeBlock, Tabs, Metric.
Formato obrigatório de retorno JSON:
{
  "title": "Título da Superfície",
  "tree": {
    "root": "root",
    "elements": {
      "root": { "key": "root", "type": "Surface", "props": { "title": "..." }, "children": ["b1", "m1"] },
      "b1": { "key": "b1", "type": "Banner", "props": { "children": "...", "description": "..." }, "parentKey": "root" },
      "m1": { "key": "m1", "type": "Metric", "props": { "label": "...", "value": "..." }, "parentKey": "root" }
    }
  }
}`;
    const headers = { "Content-Type": "application/json", ...(await this.authHeaders()) };
    const res = await fetch(this.modelEndpoint("gemini-3.8-flash", "generateContent"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: sys + "\n\nSolicitação de UI:\n" + prompt }] }],
        generationConfig: { temperature: 0.3, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) throw new Error("Kumo UITree generation failed: HTTP " + res.status);
    const data = (await res.json()) as any;
    const raw = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || "{}";
    return JSON.parse(raw);
  }
}
