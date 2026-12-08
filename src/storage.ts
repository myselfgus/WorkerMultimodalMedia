import type { Env } from "./env";

export type ArtifactKind =
  | "audio"
  | "image"
  | "video"
  | "presentation"
  | "document"
  | "mermaid"
  | "sheet"
  | "genui"
  | "script";

export interface MediaAssetMetadata {
  id: string;
  kind: ArtifactKind;
  title: string;
  key: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  workspaceId?: string;
  version?: number;
  model?: string;
  voiceName?: string;
  durationSeconds?: number;
  extra?: Record<string, unknown>;
}

export function buildMediaUrls(origin: string, asset: MediaAssetMetadata) {
  const mediaUrl = origin + "/media/" + asset.key;
  const playerUrl = origin + "/player/" + asset.id;
  const ext = asset.key.split(".").pop() || "wav";
  const localFile = "/tmp/" + asset.id + "." + ext;
  const quicktimeCommand =
    asset.kind === "audio" || asset.kind === "video"
      ? 'curl -sL "' + mediaUrl + '" -o "' + localFile + '" && osascript -e \'tell application "QuickTime Player" to activate\' -e \'tell application "QuickTime Player" to play (open POSIX file "' + localFile + '")\''
      : 'open "' + playerUrl + '"';
  const afplayCommand =
    asset.kind === "audio"
      ? 'curl -sL "' + mediaUrl + '" -o "' + localFile + '" && afplay "' + localFile + '"'
      : undefined;

  return {
    id: asset.id,
    kind: asset.kind,
    title: asset.title,
    key: asset.key,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    workspaceId: asset.workspaceId || "default",
    version: asset.version || 1,
    durationSeconds: asset.durationSeconds,
    model: asset.model,
    voiceName: asset.voiceName,
    createdAt: asset.createdAt,
    mediaUrl,
    playerUrl,
    quicktimeCommand,
    afplayCommand,
    extra: asset.extra
  };
}

export async function saveMediaAsset(
  env: Env,
  input: {
    id?: string;
    kind: ArtifactKind;
    title: string;
    ext: string;
    mimeType: string;
    bytes: Uint8Array | string;
    workspaceId?: string;
    version?: number;
    model?: string;
    voiceName?: string;
    durationSeconds?: number;
    extra?: Record<string, unknown>;
  }
): Promise<MediaAssetMetadata> {
  const id = input.id || input.kind + "-" + Date.now() + "-" + crypto.randomUUID().slice(0, 8);
  const prefix = (env.MEDIA_PREFIX || "wmm-media/").replace(/^\/+|\/+$/g, "");
  const cleanExt = input.ext.replace(/^\./, "");
  const key = prefix + "/" + input.kind + "s/" + id + "." + cleanExt;

  const body = typeof input.bytes === "string" ? new TextEncoder().encode(input.bytes) : input.bytes;

  const meta: MediaAssetMetadata = {
    id,
    kind: input.kind,
    title: input.title,
    key,
    mimeType: input.mimeType,
    sizeBytes: body.byteLength,
    createdAt: new Date().toISOString(),
    workspaceId: input.workspaceId || "default",
    version: input.version || 1,
    model: input.model,
    voiceName: input.voiceName,
    durationSeconds: input.durationSeconds,
    extra: input.extra
  };

  await env.BUCKET.put(key, body, {
    httpMetadata: {
      contentType: input.mimeType,
      cacheControl: "public, max-age=31536000"
    },
    customMetadata: {
      id: meta.id,
      kind: meta.kind,
      title: meta.title.slice(0, 200),
      workspaceId: meta.workspaceId || "default",
      createdAt: meta.createdAt,
      model: meta.model || "",
      voiceName: meta.voiceName || ""
    }
  });

  await env.BUCKET.put(prefix + "/index/" + id + ".json", JSON.stringify(meta, null, 2), {
    httpMetadata: { contentType: "application/json" }
  });

  return meta;
}

export async function getMediaAssetById(env: Env, id: string): Promise<MediaAssetMetadata | null> {
  const prefix = (env.MEDIA_PREFIX || "wmm-media/").replace(/^\/+|\/+$/g, "");
  const obj = await env.BUCKET.get(prefix + "/index/" + id + ".json");
  if (!obj) return null;
  return (await obj.json()) as MediaAssetMetadata;
}

export async function listMediaAssets(env: Env, opts?: { limit?: number; kind?: string; workspaceId?: string }): Promise<MediaAssetMetadata[]> {
  const limit = opts?.limit ?? 30;
  const prefix = (env.MEDIA_PREFIX || "wmm-media/").replace(/^\/+|\/+$/g, "");
  const listed = await env.BUCKET.list({
    prefix: prefix + "/index/",
    limit: Math.min(Math.max(limit * 2, 10), 150)
  });

  const items = await Promise.all(
    listed.objects.map(async (o) => {
      const item = await env.BUCKET.get(o.key);
      if (!item) return null;
      try {
        return (await item.json()) as MediaAssetMetadata;
      } catch {
        return null;
      }
    })
  );

  return items
    .filter((x): x is MediaAssetMetadata => {
      if (!x) return false;
      if (opts?.kind && x.kind !== opts.kind) return false;
      if (opts?.workspaceId && (x.workspaceId || "default") !== opts.workspaceId) return false;
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}