import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import type { Env } from "./env";
import { generateOmniVideo, OMNI_VIDEO_MODEL } from "./omni-video";
import { generatePresentationDeck } from "./presentation";
import { buildMediaUrls, saveMediaAsset } from "./storage";

export interface PresentationWorkflowParams {
  workspaceId?: string;
  origin: string;
  taskId: string;
  action: "presentation";
  payload: {
    topicOrContent: string;
    slideCount?: number;
    languageCode?: string;
    voiceName?: string;
    generateAudio?: boolean;
    generateImages?: boolean;
  };
}

export interface OmniVideoWorkflowParams {
  workspaceId?: string;
  origin: string;
  taskId: string;
  action: "omni_video";
  payload: {
    prompt: string;
    title?: string;
    model?: string;
    durationSeconds?: number;
    aspectRatio?: "16:9" | "9:16";
  };
}

export interface OmniVideoOutput {
  id: string;
  kind: "video";
  title: string;
  key: string;
  mimeType: string;
  sizeBytes: number;
  workspaceId: string;
  model: string;
  duration: string;
  interactionId: string;
  createdAt: string;
  mediaUrl: string;
  playerUrl: string;
  quicktimeCommand: string;
}

export type StudioWorkflowParams = PresentationWorkflowParams | OmniVideoWorkflowParams;

export class StudioWorkflow extends WorkflowEntrypoint<Env, StudioWorkflowParams> {
  async run(event: Readonly<WorkflowEvent<StudioWorkflowParams>>, step: WorkflowStep) {
    const params = event.payload;
    if (params.action === "omni_video") {
      return this.runOmniVideo(params, step);
    }
    return this.runPresentation(params, step);
  }

  private async runPresentation(params: PresentationWorkflowParams, step: WorkflowStep) {
    const { workspaceId = "default", origin, taskId, payload } = params;
    const stub = this.env.STUDIO_AGENT.get(this.env.STUDIO_AGENT.idFromName(workspaceId));

    await step.do("mark-running", async () => {
      await stub.upsertTask({
        id: taskId,
        kind: "presentation",
        status: "running",
        title: payload.topicOrContent.slice(0, 80)
      });
    });

    const deck = await step.do("generate-deck", async () => {
      return await generatePresentationDeck(this.env, origin, payload);
    });

    await step.do("record-completion", async () => {
      await stub.recordArtifactRevision({
        artifactId: deck.id,
        kind: "presentation",
        title: deck.title,
        summary: deck.subtitle,
        mediaUrl: deck.deckUrl,
        playerUrl: deck.playerUrl
      });
      await stub.upsertTask({
        id: taskId,
        kind: "presentation",
        status: "completed",
        title: deck.title,
        outputId: deck.id
      });
    });

    return deck;
  }

  private async runOmniVideo(params: OmniVideoWorkflowParams, step: WorkflowStep) {
    const { workspaceId = "default", origin, taskId, payload } = params;
    const stub = this.env.STUDIO_AGENT.get(this.env.STUDIO_AGENT.idFromName(workspaceId));
    const title = payload.title?.trim() || "Vídeo Gemini Omni (" + payload.prompt.slice(0, 60) + ")";

    await step.do("mark-running", async () => {
      await stub.upsertTask({ id: taskId, kind: "video", status: "running", title });
    });

    try {
      // Sem novas tentativas: cada chamada gera (e cobra) um vídeo novo.
      const urls = await step.do(
        "generate-omni-video",
        { retries: { limit: 0, delay: "10 seconds", backoff: "constant" }, timeout: "15 minutes" },
        async () => {
          const video = await generateOmniVideo(this.env, {
            prompt: payload.prompt,
            model: payload.model || OMNI_VIDEO_MODEL,
            durationSeconds: payload.durationSeconds,
            aspectRatio: payload.aspectRatio
          });
          const asset = await saveMediaAsset(this.env, {
            kind: "video",
            title,
            ext: "mp4",
            mimeType: video.mimeType,
            bytes: video.bytes,
            workspaceId,
            model: video.model,
            durationSeconds: Number(video.duration.replace(/s$/, "")),
            extra: { prompt: payload.prompt, interactionId: video.interactionId, duration: video.duration, aspectRatio: payload.aspectRatio || "16:9", taskId }
          });
          const u = buildMediaUrls(origin, asset);
          const out: OmniVideoOutput = {
            id: u.id,
            kind: "video",
            title: u.title,
            key: u.key,
            mimeType: u.mimeType,
            sizeBytes: u.sizeBytes,
            workspaceId: u.workspaceId,
            model: video.model,
            duration: video.duration,
            interactionId: video.interactionId,
            createdAt: u.createdAt,
            mediaUrl: u.mediaUrl,
            playerUrl: u.playerUrl,
            quicktimeCommand: u.quicktimeCommand
          };
          return out;
        }
      );

      await step.do("record-completion", async () => {
        await stub.recordArtifactRevision({
          artifactId: urls.id,
          kind: "video",
          title: urls.title,
          summary: payload.prompt.slice(0, 180),
          mediaUrl: urls.mediaUrl,
          playerUrl: urls.playerUrl
        });
        await stub.upsertTask({ id: taskId, kind: "video", status: "completed", title: urls.title, outputId: urls.id });
      });

      return urls;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await step.do("mark-failed", async () => {
        await stub.upsertTask({ id: taskId, kind: "video", status: "failed", title, error: message.slice(0, 1000) });
      });
      throw err;
    }
  }
}
