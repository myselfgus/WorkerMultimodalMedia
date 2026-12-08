import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

export interface WorkspaceInfo {
  id: string;
  title: string;
  description: string;
  defaultVoice: string;
  languageCode: string;
  updatedAt: string;
}

export interface ArtifactRevision {
  id: string;
  artifactId: string;
  version: number;
  kind: string;
  title: string;
  summary: string;
  mediaUrl: string;
  playerUrl: string;
  createdAt: string;
}

export interface StudioTaskRecord {
  id: string;
  kind: string;
  status: "queued" | "running" | "completed" | "failed";
  title: string;
  outputId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export class StudioAgent extends DurableObject<Env> {
  private initialized = false;

  private ensureSchema() {
    if (this.initialized) return;
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS workspace_meta (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        default_voice TEXT NOT NULL,
        language_code TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS artifact_revisions (
        id TEXT PRIMARY KEY,
        artifact_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        media_url TEXT NOT NULL,
        player_url TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS studio_notes (
        id TEXT PRIMARY KEY,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        artifact_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS studio_tasks (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        output_id TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    this.initialized = true;
  }

  async getSnapshot(workspaceId = "default") {
    this.ensureSchema();
    const metaRows = this.ctx.storage.sql.exec("SELECT * FROM workspace_meta WHERE id = ? LIMIT 1", workspaceId).toArray();
    let meta: WorkspaceInfo;
    if (metaRows.length === 0) {
      const now = new Date().toISOString();
      meta = {
        id: workspaceId,
        title: workspaceId === "default" ? "WMM Main Studio Workspace" : workspaceId,
        description: "Workspace persistente de artefatos multimodais, documentos, slides, diagramas e memória.",
        defaultVoice: "Charon",
        languageCode: "pt-BR",
        updatedAt: now
      };
      this.ctx.storage.sql.exec(
        "INSERT INTO workspace_meta (id, title, description, default_voice, language_code, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        meta.id, meta.title, meta.description, meta.defaultVoice, meta.languageCode, meta.updatedAt
      );
    } else {
      const r = metaRows[0] as any;
      meta = {
        id: String(r.id),
        title: String(r.title),
        description: String(r.description),
        defaultVoice: String(r.default_voice),
        languageCode: String(r.language_code),
        updatedAt: String(r.updated_at)
      };
    }

    const revisions = this.ctx.storage.sql.exec("SELECT * FROM artifact_revisions ORDER BY created_at DESC LIMIT 40").toArray().map((r: any) => ({
      id: String(r.id),
      artifactId: String(r.artifact_id),
      version: Number(r.version),
      kind: String(r.kind),
      title: String(r.title),
      summary: String(r.summary),
      mediaUrl: String(r.media_url),
      playerUrl: String(r.player_url),
      createdAt: String(r.created_at)
    }));

    const notes = this.ctx.storage.sql.exec("SELECT * FROM studio_notes ORDER BY created_at DESC LIMIT 30").toArray().map((n: any) => ({
      id: String(n.id),
      role: String(n.role),
      content: String(n.content),
      artifactId: n.artifact_id ? String(n.artifact_id) : undefined,
      createdAt: String(n.created_at)
    }));

    const tasks = this.ctx.storage.sql.exec("SELECT * FROM studio_tasks ORDER BY created_at DESC LIMIT 20").toArray().map((t: any) => ({
      id: String(t.id),
      kind: String(t.kind),
      status: String(t.status),
      title: String(t.title),
      outputId: t.output_id ? String(t.output_id) : undefined,
      error: t.error ? String(t.error) : undefined,
      createdAt: String(t.created_at),
      updatedAt: String(t.updated_at)
    }));

    return { workspace: meta, revisions, notes, tasks };
  }

  async updateWorkspaceMeta(input: { workspaceId?: string; title?: string; description?: string; defaultVoice?: string; languageCode?: string }) {
    const snap = await this.getSnapshot(input.workspaceId || "default");
    const now = new Date().toISOString();
    const updated: WorkspaceInfo = {
      id: snap.workspace.id,
      title: input.title ?? snap.workspace.title,
      description: input.description ?? snap.workspace.description,
      defaultVoice: input.defaultVoice ?? snap.workspace.defaultVoice,
      languageCode: input.languageCode ?? snap.workspace.languageCode,
      updatedAt: now
    };
    this.ctx.storage.sql.exec(
      "UPDATE workspace_meta SET title = ?, description = ?, default_voice = ?, language_code = ?, updated_at = ? WHERE id = ?",
      updated.title, updated.description, updated.defaultVoice, updated.languageCode, updated.updatedAt, updated.id
    );
    return updated;
  }

  async recordArtifactRevision(input: { artifactId: string; kind: string; title: string; summary?: string; mediaUrl: string; playerUrl: string }) {
    this.ensureSchema();
    const countRows = this.ctx.storage.sql.exec("SELECT COUNT(*) as c FROM artifact_revisions WHERE artifact_id = ?", input.artifactId).toArray();
    const version = Number((countRows[0] as any)?.c ?? 0) + 1;
    const id = input.artifactId + "-v" + version;
    const now = new Date().toISOString();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO artifact_revisions (id, artifact_id, version, kind, title, summary, media_url, player_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, input.artifactId, version, input.kind, input.title, input.summary || "", input.mediaUrl, input.playerUrl, now
    );
    return { id, artifactId: input.artifactId, version, createdAt: now };
  }

  async addNote(input: { role?: string; content: string; artifactId?: string }) {
    this.ensureSchema();
    const id = "note-" + Date.now() + "-" + crypto.randomUUID().slice(0, 6);
    const now = new Date().toISOString();
    this.ctx.storage.sql.exec(
      "INSERT INTO studio_notes (id, role, content, artifact_id, created_at) VALUES (?, ?, ?, ?, ?)",
      id, input.role || "user", input.content, input.artifactId || null, now
    );
    return { id, role: input.role || "user", content: input.content, artifactId: input.artifactId, createdAt: now };
  }

  async upsertTask(input: { id: string; kind: string; status: "queued" | "running" | "completed" | "failed"; title: string; outputId?: string; error?: string }) {
    this.ensureSchema();
    const now = new Date().toISOString();
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO studio_tasks (id, kind, status, title, output_id, error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM studio_tasks WHERE id = ?), ?), ?)",
      input.id, input.kind, input.status, input.title, input.outputId || null, input.error || null, input.id, now, now
    );
    return { ...input, updatedAt: now };
  }
}