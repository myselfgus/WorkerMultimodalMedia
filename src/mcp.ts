import {
  createDataSheetArtifact,
  createDocumentArtifact,
  createGenUiArtifact,
  createMermaidArtifact,
  KUMO_GENUI_COMPONENTS
} from "./artifacts";
import type { Env } from "./env";
import { GeminiMultimodalClient, STUDIO_VOICES, SUPPORTED_MODELS } from "./gemini-client";
import { normalizeOmniDuration, OMNI_DEFAULT_DURATION_SECONDS, OMNI_MAX_DURATION_SECONDS, OMNI_VIDEO_MODEL } from "./omni-video";
import { generatePresentationDeck } from "./presentation";
import { buildMediaUrls, getMediaAssetById, listMediaAssets, saveMediaAsset } from "./storage";

export const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const LATEST = SUPPORTED_VERSIONS[0];

type Id = string | number | null;
type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: Id;
  method?: string;
  params?: Record<string, unknown>;
};

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, mcp-protocol-version, mcp-session-id, accept",
  "access-control-expose-headers": "mcp-session-id",
  "access-control-max-age": "86400"
};

function reply(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: {
      ...(body === null ? {} : { "content-type": "application/json; charset=utf-8" }),
      ...CORS,
      ...extra
    }
  });
}

function okTool(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: (typeof data === "object" && data !== null ? data : { value: data }) as Record<string, unknown>
  };
}

function errTool(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true
  };
}

async function trackInWorkspace(
  env: Env,
  workspaceId: string | undefined,
  item: { id: string; kind: string; title: string; summary?: string; mediaUrl: string; playerUrl: string }
) {
  try {
    const wid = workspaceId || "default";
    const stub = env.STUDIO_AGENT.get(env.STUDIO_AGENT.idFromName(wid));
    await stub.recordArtifactRevision({
      artifactId: item.id,
      kind: item.kind,
      title: item.title,
      summary: item.summary,
      mediaUrl: item.mediaUrl,
      playerUrl: item.playerUrl
    });
  } catch {
    // Do not fail tool execution if DO tracking fails
  }
}

export const TOOLS = [
  {
    name: "list_voices_and_models",
    description: "Lista todas as vozes de estúdio do Gemini TTS (Charon, Kore, Aoede, Puck, Sulafat, etc.), modelos multimodais (TTS, Imagem, Vídeo Veo 3.1, Texto) e componentes Kumo GenUI disponíveis.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "rewrite_for_tts",
    description: "Converte qualquer resposta técnica, markdown ou documento em um roteiro falado natural (verbatim speech) otimizado para o Gemini 3.8 Flash TTS, com pausas (<short pause>, <breath>) e siglas pronunciáveis.",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        text: { type: "string", description: "Texto ou resposta original (pode conter markdown ou código)." },
        languageCode: { type: "string", description: "Código BCP-47 do idioma (padrão: pt-BR)." }
      }
    }
  },
  {
    name: "generate_speech",
    description: "Gera um arquivo de áudio WAV (24kHz) usando Gemini 3.8 Flash TTS a partir de um texto ou resposta, salva no R2, versiona no Workspace e devolve a URL pública, link do Web Player e o comando exato (quicktimeCommand / afplayCommand) para tocar imediatamente no QuickTime Player do Mac.",
    inputSchema: {
      type: "object",
      required: ["text"],
      properties: {
        text: { type: "string", description: "Texto a ser falado ou resposta a ser transformada em áudio." },
        title: { type: "string", description: "Título descritivo do áudio." },
        voiceName: { type: "string", description: "Voz do Gemini TTS (ex.: Charon, Kore, Aoede, Puck, Sulafat, Schedar). Padrão: Charon." },
        languageCode: { type: "string", description: "Idioma BCP-47 (ex.: pt-BR, en-US). Padrão: pt-BR." },
        style: { type: "string", description: "Direção de entrega opcional em inglês curto (ex.: warm, engaging, natural pace)." },
        rewriteForSpeech: { type: "boolean", description: "Se true (padrão), limpa markdown/código e adapta para fala natural antes de sintetizar." },
        model: { type: "string", description: "Modelo TTS (padrão: gemini-3.8-flash-tts)." },
        workspaceId: { type: "string", description: "ID do Workspace no StudioAgent (padrão: default)." },
        speakers: {
          type: "array",
          description: "Opcional: configuração para diálogo de 2 vozes.",
          items: {
            type: "object",
            required: ["speaker", "voiceName"],
            properties: { speaker: { type: "string" }, voiceName: { type: "string" } }
          }
        }
      }
    }
  },
  {
    name: "generate_image",
    description: "Gera uma imagem de alta qualidade com Gemini 3.1 Flash Image ou Gemini 3 Pro Image, salva no R2 e retorna a URL pública e player.",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        prompt: { type: "string", description: "Descrição visual detalhada da imagem." },
        title: { type: "string", description: "Título da imagem." },
        model: { type: "string", description: "Modelo de imagem (padrão: gemini-3.1-flash-image ou gemini-3-pro-image)." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "generate_video",
    description: "Inicia ou consulta a geração de um vídeo com áudio via Google Veo 3.1 (veo-3.1-fast-generate-preview / veo-3.1-generate-preview). Passe prompt para iniciar, ou operationName para consultar/baixar para o R2 e tocar no QuickTime.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Prompt cinematográfico para gerar novo vídeo (obrigatório ao iniciar)." },
        operationName: { type: "string", description: "Nome da operação long-running retornada anteriormente para checar o status e salvar no R2 quando concluído." },
        title: { type: "string", description: "Título do vídeo." },
        aspectRatio: { type: "string", enum: ["16:9", "9:16"], description: "Proporção do vídeo (padrão: 16:9)." },
        model: { type: "string", description: "Modelo Veo (padrão: veo-3.1-fast-generate-preview)." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "generate_omni_video",
    description: "Gera um vídeo com áudio via Gemini Omni 1.2 Flash (gemini-omni-1.2-flash) pela Interactions API da Vertex AI (duração de 3 a 15 s). Passe prompt para iniciar (roda no StudioWorkflow e salva o MP4 no R2), ou taskId para consultar o andamento e obter mediaUrl, playerUrl e quicktimeCommand.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Descrição do vídeo: cena, movimento de câmera, luz, contexto e áudio (obrigatório ao iniciar)." },
        taskId: { type: "string", description: "taskId retornado ao iniciar, para consultar o andamento e receber o vídeo salvo no R2." },
        durationSeconds: { type: "number", description: "Duração em segundos, de 3 a 15 (padrão: 10)." },
        aspectRatio: { type: "string", enum: ["16:9", "9:16"], description: "Proporção do vídeo (padrão do modelo: 16:9)." },
        title: { type: "string", description: "Título do vídeo." },
        model: { type: "string", description: "Modelo Gemini Omni (padrão: gemini-omni-1.2-flash)." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "generate_presentation",
    description: "Cria uma apresentação completa de slides HTML interativa sobre qualquer tema ou resposta, gerando automaticamente o roteiro de cada slide com Gemini 3.8 Flash, a narração em voz de cada slide com Gemini 3.8 Flash TTS e as ilustrações visuais com Gemini 3.1 Flash Image, com Auto-Play sincronizado.",
    inputSchema: {
      type: "object",
      required: ["topicOrContent"],
      properties: {
        topicOrContent: { type: "string", description: "Tema, documento ou conteúdo base para a apresentação." },
        slideCount: { type: "number", description: "Número de slides (1 a 8, padrão: 4)." },
        languageCode: { type: "string", description: "Idioma da apresentação e narração (padrão: pt-BR)." },
        voiceName: { type: "string", description: "Voz do narrador (padrão: Charon)." },
        generateAudio: { type: "boolean", description: "Gerar áudio TTS para cada slide (padrão: true)." },
        generateImages: { type: "boolean", description: "Gerar imagem ilustrativa para cada slide (padrão: true)." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "create_mermaid_diagram",
    description: "Cria um diagrama estrutural Mermaid v11 (flowchart, sequenceDiagram, erDiagram, stateDiagram, gantt, mindmap, timeline, classDiagram, C4Context) a partir de código Mermaid ou de uma descrição em linguagem natural, com editor ao vivo e exportação SVG/PDF.",
    inputSchema: {
      type: "object",
      required: ["promptOrCode"],
      properties: {
        title: { type: "string", description: "Título do diagrama." },
        promptOrCode: { type: "string", description: "Código Mermaid direto ou descrição do sistema/fluxo para o Gemini 3.8 Flash desenhar." },
        diagramType: { type: "string", description: "Tipo preferido (ex.: flowchart, sequenceDiagram, erDiagram, mindmap, timeline)." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "create_document",
    description: "Cria um documento rico (relatório, artigo, nota clínica, especificação) com Markdown + equações matemáticas LaTeX (KaTeX), exportação PDF paginada e narração opcional em áudio Gemini 3.8 TTS.",
    inputSchema: {
      type: "object",
      required: ["topicOrMarkdown"],
      properties: {
        title: { type: "string", description: "Título do documento." },
        topicOrMarkdown: { type: "string", description: "Conteúdo Markdown/LaTeX direto ou tema para geração pelo Gemini 3.8 Flash." },
        generateFromPrompt: { type: "boolean", description: "Se true, expande o topicOrMarkdown em um documento completo usando Gemini 3.8 Flash." },
        withAudioNarration: { type: "boolean", description: "Se true, sintetiza também a versão narrada em áudio WAV com comando QuickTime." },
        voiceName: { type: "string", description: "Voz para a narração opcional (padrão: Charon)." },
        languageCode: { type: "string", description: "Idioma (padrão: pt-BR)." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "create_data_table",
    description: "Cria uma planilha/tabela interativa Kumo com gráfico comparativo automático e exportação CSV/JSON, a partir de dados estruturados ou de um pedido em linguagem natural.",
    inputSchema: {
      type: "object",
      required: ["promptOrJson"],
      properties: {
        title: { type: "string", description: "Título da planilha/tabela." },
        promptOrJson: { type: "string", description: "Descrição dos dados a tabular/comparar." },
        columns: { type: "array", items: { type: "string" }, description: "Colunas opcionais." },
        rows: { type: "array", items: { type: "object" }, description: "Linhas opcionais." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "generate_ui_surface",
    description: "Gera e valida uma superfície Generative UI (UITree) usando o catálogo de componentes @cloudflare/kumo/catalog (Surface, Banner, Badge, Metric, Button, Table, CodeBlock, Text).",
    inputSchema: {
      type: "object",
      required: ["prompt"],
      properties: {
        title: { type: "string", description: "Título da superfície GenUI." },
        prompt: { type: "string", description: "Descrição do dashboard, card ou interface interativa desejada." },
        tree: { type: "object", description: "Árvore UITree explícita opcional." },
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." }
      }
    }
  },
  {
    name: "workspace_state",
    description: "Lê ou atualiza o estado persistente de um Workspace no StudioAgent (Durable Object SQLite): metadados, revisões de artefatos, notas de sessão e tarefas.",
    inputSchema: {
      type: "object",
      properties: {
        workspaceId: { type: "string", description: "ID do Workspace (padrão: default)." },
        action: { type: "string", enum: ["get", "update", "add_note"], description: "Ação sobre o Workspace (padrão: get)." },
        title: { type: "string", description: "Novo título do Workspace (para update)." },
        description: { type: "string", description: "Nova descrição (para update)." },
        defaultVoice: { type: "string", description: "Voz padrão do Workspace (para update)." },
        note: { type: "string", description: "Nota ou decisão de sessão (para add_note)." }
      }
    }
  },
  {
    name: "memory_remember",
    description: "Salva um fato, preferência de estilo/voz ou decisão arquitetural no Cloudflare Agent Memory (namespace wmm) e no histórico do Workspace.",
    inputSchema: {
      type: "object",
      required: ["content"],
      properties: {
        content: { type: "string", description: "Fato, preferência ou decisão a memorizar." },
        profile: { type: "string", description: "Perfil de memória (padrão: default)." },
        sessionId: { type: "string", description: "ID de sessão opcional." }
      }
    }
  },
  {
    name: "memory_recall",
    description: "Busca na memória de longo prazo do Cloudflare Agent Memory (namespace wmm) preferências do usuário, estilo, vozes favoritas e contexto de projetos anteriores.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", description: "Tópico ou pergunta para recordar da memória." },
        profile: { type: "string", description: "Perfil de memória (padrão: default)." }
      }
    }
  },
  {
    name: "list_media_assets",
    description: "Lista os artefatos gerados no WMM Studio (áudios, apresentações, documentos, diagramas Mermaid, planilhas, imagens, vídeos e superfícies GenUI), filtráveis por tipo ou workspace.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Quantidade máxima (padrão: 25)." },
        kind: { type: "string", description: "Filtro opcional por tipo: audio, presentation, document, mermaid, sheet, image, video, genui." },
        workspaceId: { type: "string", description: "Filtro opcional por workspaceId." }
      }
    }
  }
];

export async function executeTool(env: Env, origin: string, name: string, args: Record<string, unknown>) {
  const workspaceId = typeof args.workspaceId === "string" && args.workspaceId.trim() ? args.workspaceId.trim() : "default";

  switch (name) {
    case "list_voices_and_models": {
      return {
        service: "wmm",
        defaultTtsModel: env.DEFAULT_TTS_MODEL || "gemini-3.8-flash-tts",
        defaultImageModel: env.DEFAULT_IMAGE_MODEL || "gemini-3.1-flash-image",
        defaultVideoModel: env.DEFAULT_VIDEO_MODEL || "veo-3.1-fast-generate-preview",
        defaultOmniVideoModel: OMNI_VIDEO_MODEL,
        studioVoices: STUDIO_VOICES,
        supportedModels: SUPPORTED_MODELS,
        kumoGenUiComponents: KUMO_GENUI_COMPONENTS
      };
    }
    case "rewrite_for_tts": {
      const text = String(args.text || "").trim();
      if (!text) throw new Error("Parâmetro obrigatório ausente: text");
      const languageCode = typeof args.languageCode === "string" ? args.languageCode : "pt-BR";
      const client = await GeminiMultimodalClient.fromEnv(env);
      const verbatimSpeech = await client.rewriteToVerbatimSpeech(text, languageCode);
      return {
        languageCode,
        originalLength: text.length,
        spokenLength: verbatimSpeech.length,
        verbatimSpeech
      };
    }
    case "generate_speech": {
      const text = String(args.text || "").trim();
      if (!text) throw new Error("Parâmetro obrigatório ausente: text");
      const client = await GeminiMultimodalClient.fromEnv(env);
      const rewriteForSpeech = args.rewriteForSpeech !== false;
      const tts = await client.synthesizeSpeech({
        text,
        model: typeof args.model === "string" ? args.model : env.DEFAULT_TTS_MODEL,
        voiceName: typeof args.voiceName === "string" ? args.voiceName : "Charon",
        languageCode: typeof args.languageCode === "string" ? args.languageCode : "pt-BR",
        style: typeof args.style === "string" ? args.style : undefined,
        rewriteForSpeech,
        speakers: Array.isArray(args.speakers) ? (args.speakers as any) : undefined
      });
      const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Áudio Gemini TTS (" + tts.voiceName + ")";
      const asset = await saveMediaAsset(env, {
        kind: "audio",
        title,
        ext: "wav",
        mimeType: "audio/wav",
        bytes: tts.wavBytes,
        workspaceId,
        model: tts.model,
        voiceName: tts.voiceName,
        durationSeconds: tts.durationSecondsEstimate,
        extra: { languageCode: tts.languageCode, spokenScript: tts.spokenScript }
      });
      const urls = buildMediaUrls(origin, asset);
      await trackInWorkspace(env, workspaceId, {
        id: asset.id,
        kind: "audio",
        title: asset.title,
        summary: tts.spokenScript.slice(0, 180),
        mediaUrl: urls.mediaUrl,
        playerUrl: urls.playerUrl
      });
      return {
        ...urls,
        spokenScript: tts.spokenScript,
        instructionsForClient: "Para tocar imediatamente no Mac do usuário no QuickTime Player, execute o comando em quicktimeCommand via bash."
      };
    }
    case "generate_image": {
      const prompt = String(args.prompt || "").trim();
      if (!prompt) throw new Error("Parâmetro obrigatório ausente: prompt");
      const client = await GeminiMultimodalClient.fromEnv(env);
      const img = await client.generateImage({
        prompt,
        model: typeof args.model === "string" ? args.model : env.DEFAULT_IMAGE_MODEL
      });
      const ext = img.mimeType.includes("png") ? "png" : "jpg";
      const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : prompt.slice(0, 80);
      const asset = await saveMediaAsset(env, {
        kind: "image",
        title,
        ext,
        mimeType: img.mimeType,
        bytes: img.bytes,
        workspaceId,
        model: img.model,
        extra: { prompt }
      });
      const urls = buildMediaUrls(origin, asset);
      await trackInWorkspace(env, workspaceId, { id: asset.id, kind: "image", title: asset.title, summary: prompt.slice(0, 140), mediaUrl: urls.mediaUrl, playerUrl: urls.playerUrl });
      return urls;
    }
    case "generate_video": {
      const client = await GeminiMultimodalClient.fromEnv(env);
      const operationName = typeof args.operationName === "string" ? args.operationName.trim() : "";
      if (operationName) {
        const status = await client.getVideoOperation(operationName);
        if (!status.done) {
          return {
            done: false,
            operationName,
            message: "O vídeo ainda está sendo renderizado pelo Veo 3.1. Consulte novamente em 15-30 segundos com o mesmo operationName."
          };
        }
        if (status.videoBytes) {
          const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "Vídeo Veo 3.1 (" + (operationName.split("/").pop() || "video") + ")";
          const asset = await saveMediaAsset(env, {
            kind: "video",
            title,
            ext: "mp4",
            mimeType: status.mimeType || "video/mp4",
            bytes: status.videoBytes,
            workspaceId,
            model: env.DEFAULT_VIDEO_MODEL || "veo-3.1-fast-generate-preview",
            extra: { operationName }
          });
          const urls = buildMediaUrls(origin, asset);
          await trackInWorkspace(env, workspaceId, { id: asset.id, kind: "video", title: asset.title, summary: operationName, mediaUrl: urls.mediaUrl, playerUrl: urls.playerUrl });
          return { done: true, operationName, ...urls };
        }
        return { done: true, operationName, videoUri: status.videoUri, raw: status.raw };
      }
      const prompt = String(args.prompt || "").trim();
      if (!prompt) throw new Error("Informe prompt para iniciar um novo vídeo ou operationName para consultar um vídeo em andamento.");
      const started = await client.startVideoGeneration({
        prompt,
        model: typeof args.model === "string" ? args.model : env.DEFAULT_VIDEO_MODEL,
        aspectRatio: args.aspectRatio === "9:16" ? "9:16" : "16:9"
      });
      return {
        done: false,
        operationName: started.operationName,
        model: started.model,
        message: "Geração de vídeo Veo 3.1 iniciada! Chame generate_video passando este operationName após ~25 segundos para salvar no R2 e abrir no QuickTime."
      };
    }
    case "generate_omni_video": {
      const taskId = typeof args.taskId === "string" ? args.taskId.trim() : "";
      if (taskId) {
        const instance = await env.STUDIO_WORKFLOW.get(taskId);
        const st = (await instance.status()) as { status: string; output?: unknown; error?: unknown };
        if (st.status === "complete") {
          return { done: true, taskId, status: st.status, ...((st.output as Record<string, unknown>) || {}) };
        }
        if (st.status === "errored" || st.status === "terminated") {
          return { done: true, failed: true, taskId, status: st.status, error: st.error };
        }
        return {
          done: false,
          taskId,
          status: st.status,
          message: "O vídeo ainda está sendo gerado pelo Gemini Omni. Consulte de novo em 20 a 30 segundos com o mesmo taskId."
        };
      }
      const prompt = String(args.prompt || "").trim();
      if (!prompt) throw new Error("Informe prompt para gerar um novo vídeo ou taskId para consultar um vídeo em andamento.");
      const durationSeconds = normalizeOmniDuration(args.durationSeconds ?? OMNI_DEFAULT_DURATION_SECONDS);
      const aspectRatio = args.aspectRatio === "9:16" ? "9:16" : args.aspectRatio === "16:9" ? "16:9" : undefined;
      const model = typeof args.model === "string" && args.model.trim() ? args.model.trim() : OMNI_VIDEO_MODEL;
      const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : undefined;
      const newTaskId = "omni-" + crypto.randomUUID();
      await env.STUDIO_WORKFLOW.create({
        id: newTaskId,
        params: {
          workspaceId,
          origin,
          taskId: newTaskId,
          action: "omni_video",
          payload: { prompt, title, model, durationSeconds, aspectRatio }
        }
      });
      return {
        done: false,
        taskId: newTaskId,
        model,
        duration: durationSeconds + "s",
        maxDurationSeconds: OMNI_MAX_DURATION_SECONDS,
        aspectRatio: aspectRatio || "16:9",
        message: "Geração com Gemini Omni iniciada. Chame generate_omni_video com este taskId para consultar; quando terminar, o MP4 fica no R2 com mediaUrl, playerUrl e quicktimeCommand."
      };
    }
    case "generate_presentation": {
      const topicOrContent = String(args.topicOrContent || "").trim();
      if (!topicOrContent) throw new Error("Parâmetro obrigatório ausente: topicOrContent");
      const deck = await generatePresentationDeck(env, origin, {
        topicOrContent,
        slideCount: typeof args.slideCount === "number" ? args.slideCount : 4,
        languageCode: typeof args.languageCode === "string" ? args.languageCode : "pt-BR",
        voiceName: typeof args.voiceName === "string" ? args.voiceName : "Charon",
        generateAudio: args.generateAudio !== false,
        generateImages: args.generateImages !== false
      });
      await trackInWorkspace(env, workspaceId, { id: deck.id, kind: "presentation", title: deck.title, summary: deck.subtitle, mediaUrl: deck.deckUrl, playerUrl: deck.playerUrl });
      return {
        ...deck,
        openPresentationCommand: 'open "' + deck.deckUrl + '"',
        firstSlideQuicktimeCommand: deck.slides[0]?.audioUrl
          ? 'curl -sL "' + deck.slides[0].audioUrl + '" -o "/tmp/' + deck.id + '-s1.wav" && osascript -e \'tell application "QuickTime Player" to activate\' -e \'tell application "QuickTime Player" to play (open POSIX file "/tmp/' + deck.id + '-s1.wav")\''
          : undefined
      };
    }
    case "create_mermaid_diagram": {
      const promptOrCode = String(args.promptOrCode || "").trim();
      if (!promptOrCode) throw new Error("Parâmetro obrigatório ausente: promptOrCode");
      const res = await createMermaidArtifact(env, origin, {
        title: typeof args.title === "string" ? args.title : undefined,
        promptOrCode,
        diagramType: typeof args.diagramType === "string" ? args.diagramType : undefined,
        workspaceId
      });
      await trackInWorkspace(env, workspaceId, { id: res.id, kind: "mermaid", title: res.title, summary: res.diagramType, mediaUrl: res.mediaUrl, playerUrl: res.playerUrl });
      return res;
    }
    case "create_document": {
      const topicOrMarkdown = String(args.topicOrMarkdown || "").trim();
      if (!topicOrMarkdown) throw new Error("Parâmetro obrigatório ausente: topicOrMarkdown");
      const res = await createDocumentArtifact(env, origin, {
        title: typeof args.title === "string" ? args.title : undefined,
        topicOrMarkdown,
        generateFromPrompt: Boolean(args.generateFromPrompt),
        withAudioNarration: Boolean(args.withAudioNarration),
        voiceName: typeof args.voiceName === "string" ? args.voiceName : "Charon",
        languageCode: typeof args.languageCode === "string" ? args.languageCode : "pt-BR",
        workspaceId
      });
      await trackInWorkspace(env, workspaceId, { id: res.id, kind: "document", title: res.title, summary: res.markdown.slice(0, 140), mediaUrl: res.mediaUrl, playerUrl: res.playerUrl });
      return res;
    }
    case "create_data_table": {
      const promptOrJson = String(args.promptOrJson || "").trim();
      if (!promptOrJson) throw new Error("Parâmetro obrigatório ausente: promptOrJson");
      const res = await createDataSheetArtifact(env, origin, {
        title: typeof args.title === "string" ? args.title : undefined,
        promptOrJson,
        columns: Array.isArray(args.columns) ? (args.columns as string[]) : undefined,
        rows: Array.isArray(args.rows) ? (args.rows as any) : undefined,
        workspaceId
      });
      await trackInWorkspace(env, workspaceId, { id: res.id, kind: "sheet", title: res.title, summary: res.columns.join(", "), mediaUrl: res.mediaUrl, playerUrl: res.playerUrl });
      return res;
    }
    case "generate_ui_surface": {
      const prompt = String(args.prompt || "").trim();
      if (!prompt) throw new Error("Parâmetro obrigatório ausente: prompt");
      const res = await createGenUiArtifact(env, origin, {
        title: typeof args.title === "string" ? args.title : undefined,
        prompt,
        tree: args.tree && typeof args.tree === "object" ? (args.tree as any) : undefined,
        workspaceId
      });
      await trackInWorkspace(env, workspaceId, { id: res.id, kind: "genui", title: res.title, summary: "Kumo UITree", mediaUrl: res.mediaUrl, playerUrl: res.playerUrl });
      return res;
    }
    case "workspace_state": {
      const stub = env.STUDIO_AGENT.get(env.STUDIO_AGENT.idFromName(workspaceId));
      const action = typeof args.action === "string" ? args.action : "get";
      if (action === "update") {
        const updated = await stub.updateWorkspaceMeta({
          workspaceId,
          title: typeof args.title === "string" ? args.title : undefined,
          description: typeof args.description === "string" ? args.description : undefined,
          defaultVoice: typeof args.defaultVoice === "string" ? args.defaultVoice : undefined
        });
        return { action: "update", workspace: updated };
      }
      if (action === "add_note") {
        const note = await stub.addNote({
          content: String(args.note || ""),
          role: "user"
        });
        return { action: "add_note", note };
      }
      return await stub.getSnapshot(workspaceId);
    }
    case "memory_remember": {
      const content = String(args.content || "").trim();
      if (!content) throw new Error("Parâmetro obrigatório ausente: content");
      const profileName = typeof args.profile === "string" && args.profile.trim() ? args.profile.trim() : "default";
      const stub = env.STUDIO_AGENT.get(env.STUDIO_AGENT.idFromName(profileName));
      const note = await stub.addNote({ role: "memory", content });
      let cloudflareMemory: unknown = null;
      if (env.MEMORY && typeof env.MEMORY.getProfile === "function") {
        try {
          const profile = await env.MEMORY.getProfile(profileName);
          cloudflareMemory = await profile.remember({
            content,
            sessionId: typeof args.sessionId === "string" ? args.sessionId : undefined
          });
        } catch (e) {
          cloudflareMemory = { status: "stored_in_studio_agent_sql", detail: String(e) };
        }
      }
      return { ok: true, profile: profileName, note, cloudflareMemory };
    }
    case "memory_recall": {
      const query = String(args.query || "").trim();
      if (!query) throw new Error("Parâmetro obrigatório ausente: query");
      const profileName = typeof args.profile === "string" && args.profile.trim() ? args.profile.trim() : "default";
      const stub = env.STUDIO_AGENT.get(env.STUDIO_AGENT.idFromName(profileName));
      const snap = await stub.getSnapshot(profileName);
      let recallAnswer: unknown = null;
      if (env.MEMORY && typeof env.MEMORY.getProfile === "function") {
        try {
          const profile = await env.MEMORY.getProfile(profileName);
          recallAnswer = await profile.recall(query, { responseLength: "medium" });
        } catch (e) {
          recallAnswer = { status: "fallback_to_studio_agent_sql", detail: String(e) };
        }
      }
      return {
        profile: profileName,
        query,
        agentMemory: recallAnswer,
        workspaceNotes: snap.notes,
        recentRevisions: snap.revisions.slice(0, 10)
      };
    }
    case "list_media_assets": {
      const limit = typeof args.limit === "number" ? args.limit : 25;
      const kind = typeof args.kind === "string" && args.kind.trim() ? args.kind.trim() : undefined;
      const wid = typeof args.workspaceId === "string" && args.workspaceId.trim() ? args.workspaceId.trim() : undefined;
      const assets = await listMediaAssets(env, { limit, kind, workspaceId: wid });
      return {
        count: assets.length,
        assets: assets.map((a) => buildMediaUrls(origin, a))
      };
    }
    default:
      throw new Error("Ferramenta desconhecida: " + name);
  }
}

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  if (request.method === "OPTIONS") return reply(null, 204);
  if (request.method === "GET") {
    return reply({
      name: "wmm",
      title: "WMM — Agentic Office & Multimodal Studio MCP",
      version: "0.2.0",
      protocolVersion: LATEST,
      tools: TOOLS
    });
  }
  if (request.method !== "POST") {
    return reply({ error: "method_not_allowed" }, 405, { allow: "GET, POST, OPTIONS" });
  }
  let msg: JsonRpcRequest;
  try {
    msg = (await request.json()) as JsonRpcRequest;
  } catch {
    return reply({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  if (!msg || msg.jsonrpc !== "2.0") {
    return reply({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" } }, 400);
  }
  if (msg.method === undefined || msg.id === undefined || msg.id === null) {
    return reply(null, 202);
  }
  const { id, method, params = {} } = msg;
  try {
    switch (method) {
      case "initialize": {
        const reqVer = typeof params.protocolVersion === "string" ? params.protocolVersion : LATEST;
        return reply({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: SUPPORTED_VERSIONS.includes(reqVer) ? reqVer : LATEST,
            capabilities: {
              tools: { listChanged: false },
              resources: { listChanged: false },
              prompts: { listChanged: false }
            },
            serverInfo: {
              name: "wmm",
              title: "WMM — Agentic Office & Multimodal Studio",
              version: "0.2.0"
            },
            instructions: "WMM (Worker Multimodal Media & Agentic Office Studio) cria áudios naturais (Gemini 3.8 Flash TTS) com comando para tocar no QuickTime Player, apresentações de slides narradas e ilustradas, diagramas Mermaid v11, documentos ricos Markdown+LaTeX (KaTeX) com exportação PDF, tabelas/planilhas com gráficos, superfícies GenUI Kumo (@cloudflare/kumo/catalog), vídeos Veo 3.1 e mantém estado persistente por Workspace (StudioAgent DO) e Agent Memory (wmm)."
          }
        });
      }
      case "ping":
        return reply({ jsonrpc: "2.0", id, result: {} });
      case "tools/list":
        return reply({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      case "tools/call": {
        const toolName = String(params.name || "");
        const toolArgs = (params.arguments ?? {}) as Record<string, unknown>;
        try {
          const out = await executeTool(env, origin, toolName, toolArgs);
          return reply({ jsonrpc: "2.0", id, result: okTool(out) });
        } catch (err) {
          return reply({ jsonrpc: "2.0", id, result: errTool(err instanceof Error ? err.message : String(err)) });
        }
      }
      case "resources/list": {
        const assets = await listMediaAssets(env, { limit: 25 });
        return reply({
          jsonrpc: "2.0",
          id,
          result: {
            resources: assets.map((a) => ({
              uri: "wmm://media/" + a.id,
              name: a.title,
              description: "[" + a.kind + "] " + a.mimeType + " (" + a.sizeBytes + " bytes)",
              mimeType: "application/json"
            }))
          }
        });
      }
      case "resources/read": {
        const uri = String(params.uri || "");
        const m = uri.match(/^wmm:\/\/media\/(.+)$/);
        if (!m) {
          return reply({ jsonrpc: "2.0", id, error: { code: -32002, message: "Resource not found: " + uri } });
        }
        const asset = await getMediaAssetById(env, m[1]!);
        if (!asset) {
          return reply({ jsonrpc: "2.0", id, error: { code: -32002, message: "Asset not found: " + m[1] } });
        }
        return reply({
          jsonrpc: "2.0",
          id,
          result: {
            contents: [{ uri, mimeType: "application/json", text: JSON.stringify(buildMediaUrls(origin, asset), null, 2) }]
          }
        });
      }
      case "prompts/list":
        return reply({
          jsonrpc: "2.0",
          id,
          result: {
            prompts: [
              {
                name: "speak-response-in-quicktime",
                title: "Transformar resposta em áudio e tocar no QuickTime",
                description: "Roteiriza uma resposta em fala natural com Gemini 3.8 Flash TTS e abre no QuickTime Player.",
                arguments: [
                  { name: "content", description: "Conteúdo ou resposta a ser narrada", required: true },
                  { name: "voiceName", description: "Voz do Gemini TTS (padrão: Charon)", required: false }
                ]
              },
              {
                name: "create-narrated-slides",
                title: "Criar apresentação de slides com áudio e imagens",
                description: "Gera um deck de slides interativo com narração Gemini 3.8 TTS e imagens Gemini 3.1 Flash Image.",
                arguments: [{ name: "topic", description: "Tema ou conteúdo da apresentação", required: true }]
              }
            ]
          }
        });
      default:
        return reply({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + method } });
    }
  } catch (err) {
    return reply({
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: err instanceof Error ? err.message : "Internal server error" }
    });
  }
}