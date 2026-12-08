import type { Env } from "./env";
import { GeminiMultimodalClient } from "./gemini-client";
import { buildMediaUrls, saveMediaAsset } from "./storage";

export interface GeneratedSlide {
  index: number;
  title: string;
  bullets: string[];
  narration: string;
  imagePrompt: string;
  audioUrl?: string;
  audioDurationSeconds?: number;
  imageUrl?: string;
}

export interface GeneratedDeck {
  id: string;
  title: string;
  subtitle: string;
  languageCode: string;
  voiceName: string;
  slides: GeneratedSlide[];
  deckUrl: string;
  playerUrl: string;
  createdAt: string;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderSlideDeckHtml(deck: {
  id: string;
  title: string;
  subtitle: string;
  voiceName: string;
  slides: GeneratedSlide[];
}): string {
  const slidesJson = JSON.stringify(deck.slides);
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(deck.title)} — WMM Presentation</title>
  <style>
    :root {
      --bg: #090a0f;
      --card: #12151f;
      --border: #23283b;
      --text: #f4f6fb;
      --muted: #9aa3b8;
      --accent: #6366f1;
      --accent-2: #22d3ee;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: radial-gradient(circle at top right, #1a1f35 0%, var(--bg) 60%);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif;
      display: flex;
      flex-direction: column;
    }
    header {
      padding: 18px 28px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      background: rgba(18, 21, 31, 0.85);
      backdrop-filter: blur(12px);
    }
    .brand {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .brand h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 650;
      letter-spacing: -0.02em;
    }
    .brand span {
      font-size: 13px;
      color: var(--muted);
    }
    .controls {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    button {
      background: var(--card);
      color: var(--text);
      border: 1px solid var(--border);
      padding: 9px 16px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 550;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    button:hover {
      border-color: var(--accent);
      background: #191e2e;
    }
    button.primary {
      background: linear-gradient(135deg, var(--accent), #4f46e5);
      border-color: transparent;
    }
    main {
      flex: 1;
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 28px;
      padding: 32px;
      max-width: 1400px;
      width: 100%;
      margin: 0 auto;
      align-items: center;
    }
    @media (max-width: 960px) {
      main { grid-template-columns: 1fr; }
    }
    .slide-card {
      background: rgba(18, 21, 31, 0.9);
      border: 1px solid var(--border);
      border-radius: 20px;
      padding: 36px;
      box-shadow: 0 24px 60px rgba(0,0,0,0.45);
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .slide-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--accent-2);
      font-weight: 600;
    }
    .slide-title {
      margin: 0;
      font-size: 32px;
      line-height: 1.2;
      letter-spacing: -0.025em;
    }
    ul.bullets {
      margin: 8px 0 0;
      padding-left: 20px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-size: 18px;
      line-height: 1.5;
      color: #dbe2f4;
    }
    .narration-box {
      margin-top: 12px;
      padding: 16px 18px;
      background: rgba(9, 10, 15, 0.65);
      border-left: 3px solid var(--accent);
      border-radius: 10px;
      font-size: 14px;
      line-height: 1.65;
      color: var(--muted);
    }
    .visual-pane {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .visual-frame {
      width: 100%;
      aspect-ratio: 16 / 10;
      background: #0d1018;
      border: 1px solid var(--border);
      border-radius: 18px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .visual-frame img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .audio-bar {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    audio {
      width: 100%;
      height: 38px;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <h1>${escapeHtml(deck.title)}</h1>
      <span>${escapeHtml(deck.subtitle || "Apresentação Multimodal com Gemini 3.8 TTS & Imagens")}</span>
    </div>
    <div class="controls">
      <button id="prevBtn">← Anterior</button>
      <span id="counter" style="font-size:13px;color:var(--muted);min-width:64px;text-align:center;">1 / ${deck.slides.length}</span>
      <button id="nextBtn">Próximo →</button>
      <button id="autoBtn" class="primary">▶ Auto-Play com Voz</button>
    </div>
  </header>
  <main>
    <section class="slide-card">
      <div class="slide-badge" id="slideBadge">SLIDE 1</div>
      <h2 class="slide-title" id="slideTitle"></h2>
      <ul class="bullets" id="slideBullets"></ul>
      <div class="narration-box" id="slideNarration"></div>
    </section>
    <aside class="visual-pane">
      <div class="visual-frame" id="visualFrame"></div>
      <div class="audio-bar">
        <span style="font-size:12px;color:var(--muted);">Narração Gemini 3.8 Flash TTS (${escapeHtml(deck.voiceName)})</span>
        <audio id="audioPlayer" controls preload="auto"></audio>
      </div>
    </aside>
  </main>
  <script>
    const slides = ${slidesJson};
    let idx = 0;
    let autoPlay = false;

    const badgeEl = document.getElementById("slideBadge");
    const titleEl = document.getElementById("slideTitle");
    const bulletsEl = document.getElementById("slideBullets");
    const narrationEl = document.getElementById("slideNarration");
    const visualEl = document.getElementById("visualFrame");
    const counterEl = document.getElementById("counter");
    const audioEl = document.getElementById("audioPlayer");
    const autoBtn = document.getElementById("autoBtn");

    function render(playNow = false) {
      const s = slides[idx];
      badgeEl.textContent = "SLIDE " + s.index + " DE " + slides.length;
      titleEl.textContent = s.title;
      counterEl.textContent = (idx + 1) + " / " + slides.length;
      bulletsEl.innerHTML = (s.bullets || []).map(b => "<li>" + b + "</li>").join("");
      narrationEl.textContent = s.narration || "";

      if (s.imageUrl) {
        visualEl.innerHTML = '<img src="' + s.imageUrl + '" alt="Slide visual" />';
      } else {
        visualEl.innerHTML = '<div style="padding:24px;color:#64748b;text-align:center;font-size:14px;">' + (s.imagePrompt || "Sem imagem") + '</div>';
      }

      if (s.audioUrl) {
        audioEl.src = s.audioUrl;
        if (playNow) {
          audioEl.play().catch(() => {});
        }
      } else {
        audioEl.removeAttribute("src");
      }
    }

    document.getElementById("prevBtn").onclick = () => {
      if (idx > 0) { idx--; render(autoPlay); }
    };
    document.getElementById("nextBtn").onclick = () => {
      if (idx < slides.length - 1) { idx++; render(autoPlay); }
    };
    autoBtn.onclick = () => {
      autoPlay = !autoPlay;
      autoBtn.textContent = autoPlay ? "⏸ Pausar Auto-Play" : "▶ Auto-Play com Voz";
      if (autoPlay) audioEl.play().catch(() => {});
      else audioEl.pause();
    };
    audioEl.onended = () => {
      if (autoPlay && idx < slides.length - 1) {
        idx++;
        render(true);
      } else if (idx >= slides.length - 1) {
        autoPlay = false;
        autoBtn.textContent = "▶ Auto-Play com Voz";
      }
    };
    window.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") document.getElementById("nextBtn").click();
      if (e.key === "ArrowLeft") document.getElementById("prevBtn").click();
    });
    render(false);
  </script>
</body>
</html>`;
}

export async function generatePresentationDeck(
  env: Env,
  origin: string,
  input: {
    topicOrContent: string;
    slideCount?: number;
    languageCode?: string;
    voiceName?: string;
    generateAudio?: boolean;
    generateImages?: boolean;
    ttsModel?: string;
    imageModel?: string;
  }
): Promise<GeneratedDeck> {
  const client = await GeminiMultimodalClient.fromEnv(env);
  const languageCode = input.languageCode || "pt-BR";
  const voiceName = input.voiceName || "Charon";
  const withAudio = input.generateAudio !== false;
  const withImages = input.generateImages !== false;

  const plan = await client.planPresentation({
    topicOrContent: input.topicOrContent,
    slideCount: input.slideCount ?? 4,
    languageCode
  });

  const deckId = `deck-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;

  const slides: GeneratedSlide[] = await Promise.all(
    plan.slides.map(async (s) => {
      const slide: GeneratedSlide = {
        index: s.index,
        title: s.title,
        bullets: s.bullets,
        narration: s.narration,
        imagePrompt: s.imagePrompt
      };

      const tasks: Promise<void>[] = [];

      if (withAudio && s.narration) {
        tasks.push(
          (async () => {
            const tts = await client.synthesizeSpeech({
              text: s.narration,
              model: input.ttsModel || env.DEFAULT_TTS_MODEL || "gemini-3.8-flash-tts",
              voiceName,
              languageCode,
              rewriteForSpeech: false
            });
            const savedAudio = await saveMediaAsset(env, {
              id: `${deckId}-s${s.index}-audio`,
              kind: "audio",
              title: `${plan.title} - Slide ${s.index}`,
              ext: "wav",
              mimeType: "audio/wav",
              bytes: tts.wavBytes,
              model: tts.model,
              voiceName: tts.voiceName,
              durationSeconds: tts.durationSecondsEstimate
            });
            slide.audioUrl = `${origin}/media/${savedAudio.key}`;
            slide.audioDurationSeconds = tts.durationSecondsEstimate;
          })()
        );
      }

      if (withImages && s.imagePrompt) {
        tasks.push(
          (async () => {
            try {
              const img = await client.generateImage({
                prompt: s.imagePrompt,
                model: input.imageModel || env.DEFAULT_IMAGE_MODEL || "gemini-3.1-flash-image"
              });
              const ext = img.mimeType.includes("png") ? "png" : "jpg";
              const savedImg = await saveMediaAsset(env, {
                id: `${deckId}-s${s.index}-img`,
                kind: "image",
                title: `${plan.title} - Slide ${s.index} Visual`,
                ext,
                mimeType: img.mimeType,
                bytes: img.bytes,
                model: img.model
              });
              slide.imageUrl = `${origin}/media/${savedImg.key}`;
            } catch {
              // Keep slide working even if image generation hits quota/safety
            }
          })()
        );
      }

      await Promise.all(tasks);
      return slide;
    })
  );

  const html = renderSlideDeckHtml({
    id: deckId,
    title: plan.title,
    subtitle: plan.subtitle,
    voiceName,
    slides
  });

  const savedDeck = await saveMediaAsset(env, {
    id: deckId,
    kind: "presentation",
    title: plan.title,
    ext: "html",
    mimeType: "text/html; charset=utf-8",
    bytes: html,
    model: "gemini-3.8-flash + gemini-3.8-flash-tts + gemini-3.1-flash-image",
    voiceName,
    extra: {
      subtitle: plan.subtitle,
      slideCount: slides.length,
      slides
    }
  });

  const urls = buildMediaUrls(origin, savedDeck);

  return {
    id: deckId,
    title: plan.title,
    subtitle: plan.subtitle,
    languageCode,
    voiceName,
    slides,
    deckUrl: urls.mediaUrl,
    playerUrl: urls.playerUrl,
    createdAt: savedDeck.createdAt
  };
}
