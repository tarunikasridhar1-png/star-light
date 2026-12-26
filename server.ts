import 'dotenv/config';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';

const PORT = 3000;
const MEDIA_DIR = path.resolve(process.cwd(), 'data', 'media');
const STARTER_VIDEOS_DIR = path.resolve(process.cwd(), 'src', 'assets', 'videos');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

// Module-scope Gemini SDK clients
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const mediaBetaAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { timeout: 300_000, headers: { 'User-Agent': 'aistudio-build' } },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function formatGeminiError(err: unknown): { status: number; message: string; hint?: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message: 'GEMINI_API_KEY is not configured on the server.',
      hint: 'Add your Gemini API key in Settings > Secrets to enable AI features.',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('403') || lower.includes('401')) {
    return {
      status: 403,
      message: rawMessage,
      hint: 'Please check or select a valid API key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: rawMessage,
      hint: 'Quota reached or paid-tier key required for this model. You can select a billing-enabled key in Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: rawMessage,
      hint: 'The requested Gemini model or resource was not found on this API tier.',
    };
  }
  return {
    status: 500,
    message: rawMessage,
  };
}

function getMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

function safeResolveMediaFile(urlPath: string): { fullPath: string; mimeType: string } | null {
  if (urlPath.startsWith('/api/media/')) {
    const base = path.basename(urlPath.replace('/api/media/', '').split('?')[0]);
    if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
    const fullPath = path.resolve(MEDIA_DIR, base);
    if (!fullPath.startsWith(MEDIA_DIR) || !fs.existsSync(fullPath)) return null;
    return { fullPath, mimeType: getMimeType(base) };
  }
  if (urlPath.startsWith('/src/assets/videos/')) {
    const base = path.basename(urlPath.replace('/src/assets/videos/', '').split('?')[0]);
    if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
    const fullPath = path.resolve(STARTER_VIDEOS_DIR, base);
    if (!fullPath.startsWith(STARTER_VIDEOS_DIR) || !fs.existsSync(fullPath)) return null;
    return { fullPath, mimeType: getMimeType(base) };
  }
  return null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 45 * 1024 * 1024 },
});

interface LiveChatMsg {
  id: string;
  senderName: string;
  text: string;
  timestamp: number;
}

interface LiveRoom {
  streamId: string;
  title: string;
  hostName: string;
  category: string;
  hostWs: WebSocket;
  viewers: Set<WebSocket>;
  latestFrame: string | null;
  messages: LiveChatMsg[];
  startedAt: number;
}

const liveRooms = new Map<string, LiveRoom>();
const lobbySubscribers = new Set<WebSocket>();

function getPublicRoomList() {
  return Array.from(liveRooms.values()).map((r) => ({
    streamId: r.streamId,
    title: r.title,
    hostName: r.hostName,
    category: r.category,
    viewerCount: r.viewers.size + 1,
    latestFrame: r.latestFrame,
    startedAt: r.startedAt,
  }));
}

function broadcastLobby() {
  const payload = JSON.stringify({ type: 'rooms:list', rooms: getPublicRoomList() });
  for (const ws of lobbySubscribers) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function broadcastToRoom(room: LiveRoom, payloadObj: unknown) {
  const payload = JSON.stringify(payloadObj);
  if (room.hostWs.readyState === WebSocket.OPEN) {
    room.hostWs.send(payload);
  }
  for (const viewer of room.viewers) {
    if (viewer.readyState === WebSocket.OPEN) {
      viewer.send(payload);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'star-light' });
  });

  // Serve uploaded & generated media with Range support for HTML5 <video> and <audio>
  app.get('/api/media/:filename', (req, res) => {
    const base = path.basename(req.params.filename);
    if (!/^[a-zA-Z0-9._-]+$/.test(base)) {
      res.status(400).json({ error: 'Invalid filename' });
      return;
    }
    const filePath = path.resolve(MEDIA_DIR, base);
    if (!filePath.startsWith(MEDIA_DIR) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Media not found' });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    const mimeType = getMimeType(base);
    const range = req.headers.range;

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (Number.isNaN(start) || start >= total || end >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': mimeType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Length': total,
      'Accept-Ranges': 'bytes',
      'Content-Type': mimeType,
    });
    fs.createReadStream(filePath).pipe(res);
  });

  // Upload user video, image, or audio file
  app.post('/api/upload/media', upload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({ error: 'No file provided' });
      return;
    }
    const rawExt = path.extname(req.file.originalname || '').toLowerCase();
    const allowedExts = new Set(['.mp4', '.webm', '.mov', '.jpg', '.jpeg', '.png', '.webp', '.mp3', '.wav']);
    const ext = allowedExts.has(rawExt) ? rawExt : '.bin';
    const filename = `upload_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
    const dest = path.resolve(MEDIA_DIR, filename);
    fs.writeFileSync(dest, req.file.buffer);
    res.json({
      url: `/api/media/${filename}`,
      filename,
      mimeType: req.file.mimetype || getMimeType(filename),
      size: req.file.size,
    });
  });

  // Active live stream rooms
  app.get('/api/live/rooms', (_req, res) => {
    res.json({ rooms: getPublicRoomList() });
  });

  // List available preset voices for Live API (gemini-4-live)
  app.get('/api/gemini/voices', async (_req, res) => {
    try {
      const { voices = [] } = await liveAi.voices.list({
        type: ['prebuilt'],
        page_size: 40,
      });
      res.json({
        voices: voices.map((v) => ({
          id: v.id,
          displayName: v.display_name || v.id,
          description: v.description || '',
          gender: v.gender || '',
          accent: v.accent || '',
        })),
      });
    } catch {
      res.json({
        voices: [
          { id: 'Zephyr', displayName: 'Zephyr', description: 'Warm conversational studio host' },
          { id: 'Puck', displayName: 'Puck', description: 'Bright, energetic creator co-host' },
          { id: 'Charon', displayName: 'Charon', description: 'Calm, analytical cinema critic' },
          { id: 'Kore', displayName: 'Kore', description: 'Crisp documentary narrator' },
          { id: 'Fenrir', displayName: 'Fenrir', description: 'Deep resonant midnight host' },
        ],
      });
    }
  });

  // 1. Animate Image into Video (gemini-omni-1.2-flash via Interactions API)
  app.post('/api/gemini/animate-image', async (req, res) => {
    try {
      const { imageBase64, mimeType, prompt, aspectRatio, duration } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        prompt?: string;
        aspectRatio?: string;
        duration?: string;
      };
      if (!imageBase64 || !mimeType) {
        res.status(400).json({ error: 'An image file is required to animate into video.' });
        return;
      }
      const cleanAspect = aspectRatio === '9:16' ? '9:16' : '16:9';
      const validDur = typeof duration === 'string' && /^(?:[3-9]|1[0-5])s$/.test(duration) ? duration : '8s';

      const interaction = await mediaBetaAi.interactions.create(
        {
          model: 'gemini-omni-1.2-flash',
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: imageBase64,
            },
            {
              type: 'text',
              text:
                (prompt && prompt.trim()) ||
                'Animate this scene with smooth cinematic camera motion, natural atmospheric depth, and lifelike movement.',
            },
          ],
          background: false,
          store: true,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: cleanAspect,
            duration: validDur,
            resolution: '720p',
          },
        },
        { timeout: 300_000 }
      );

      const videoPart = interaction.output_video;
      let videoBuffer: Buffer;
      if (videoPart?.data) {
        videoBuffer = Buffer.from(videoPart.data, 'base64');
      } else if (videoPart?.uri) {
        const parsedUri = new URL(videoPart.uri);
        if (parsedUri.protocol !== 'https:' || parsedUri.hostname !== 'generativelanguage.googleapis.com') {
          throw new Error(`Unexpected video output host: ${parsedUri.origin}`);
        }
        const upstream = await fetch(parsedUri, {
          headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
        });
        if (!upstream.ok) {
          throw new Error(`Video download failed: HTTP ${upstream.status}`);
        }
        videoBuffer = Buffer.from(await upstream.arrayBuffer());
      } else {
        throw new Error(`No video returned (status: ${interaction.status ?? 'unknown'})`);
      }

      const filename = `omni_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.mp4`;
      fs.writeFileSync(path.resolve(MEDIA_DIR, filename), videoBuffer);

      res.json({
        videoUrl: `/api/media/${filename}`,
        interactionId: interaction.id,
        aspectRatio: cleanAspect,
        duration: validDur,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // 2. Generate Music (lyria-4 default, lyria-3.5 image-to-music, lyria-3-clip-preview 30s clips)
  app.post('/api/gemini/generate-music', async (req, res) => {
    try {
      const { prompt, model, outputFormat, imageBase64, imageMimeType, previousInteractionId } = req.body as {
        prompt?: string;
        model?: string;
        outputFormat?: string;
        imageBase64?: string;
        imageMimeType?: string;
        previousInteractionId?: string;
      };

      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Please describe the track you want to compose.' });
        return;
      }

      let selectedModel = 'lyria-4';
      if (model === 'lyria-3.5' || model === 'lyria-3-clip-preview' || model === 'lyria-4') {
        selectedModel = model;
      }
      if (imageBase64 && selectedModel === 'lyria-4') {
        selectedModel = 'lyria-3.5';
      }

      let inputPayload: string | Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mime_type: string }> =
        prompt.trim();

      if (imageBase64 && imageMimeType && (selectedModel === 'lyria-3.5' || selectedModel === 'lyria-3-clip-preview')) {
        inputPayload = [
          { type: 'text', text: prompt.trim() },
          { type: 'image', data: imageBase64, mime_type: imageMimeType },
        ];
      }

      const wantsWav = selectedModel === 'lyria-4' && outputFormat === 'wav';
      const interaction = await mediaBetaAi.interactions.create({
        model: selectedModel,
        input: inputPayload,
        ...(previousInteractionId && selectedModel === 'lyria-4'
          ? { previous_interaction_id: previousInteractionId }
          : {}),
        ...(wantsWav ? { response_format: { type: 'audio', mime_type: 'audio/wav' } } : {}),
        store: selectedModel === 'lyria-4',
      });

      const generatedAudio = interaction.output_audio;
      if (!generatedAudio?.data) {
        throw new Error(`No audio returned (status: ${interaction.status ?? 'unknown'})`);
      }

      const mimeType = generatedAudio.mime_type || (wantsWav ? 'audio/wav' : 'audio/mpeg');
      const ext = mimeType.includes('wav') ? '.wav' : '.mp3';
      const filename = `lyria_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      const audioBuffer = Buffer.from(generatedAudio.data, 'base64');
      fs.writeFileSync(path.resolve(MEDIA_DIR, filename), audioBuffer);

      res.json({
        audioUrl: `/api/media/${filename}`,
        mimeType,
        lyrics: interaction.output_text ?? '',
        interactionId: interaction.id,
        model: selectedModel,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Instrumental Audio Reference for lyria-4
  app.post('/api/gemini/music-with-reference', upload.single('audio'), async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      if (!req.file || !prompt) {
        res.status(400).json({ error: 'Instrumental audio clip (WAV/MP3) and prompt are required.' });
        return;
      }
      const rawMime = (req.file.mimetype || '').toLowerCase();
      let normalizedMime = 'audio/mpeg';
      if (rawMime.includes('wav') || rawMime.includes('wave')) {
        normalizedMime = 'audio/wav';
      } else if (rawMime.includes('mpeg') || rawMime.includes('mp3')) {
        normalizedMime = 'audio/mpeg';
      } else {
        res.status(400).json({ error: 'Unsupported audio reference format. Upload instrumental MP3 or WAV.' });
        return;
      }

      const audioRef = await mediaBetaAi.files.upload({
        file: new Blob([new Uint8Array(req.file.buffer)], { type: normalizedMime }),
        config: { mimeType: normalizedMime },
      });
      if (!audioRef.uri) {
        throw new Error('Audio reference upload failed: missing URI');
      }
      const refMimeType =
        audioRef.mimeType === 'audio/mpeg' || audioRef.mimeType === 'audio/wav'
          ? audioRef.mimeType
          : normalizedMime;

      const arranged = await mediaBetaAi.interactions.create({
        model: 'lyria-4',
        input: [
          { type: 'text', text: prompt },
          { type: 'audio', uri: audioRef.uri, mime_type: refMimeType },
        ],
        store: true,
      });

      const generatedAudio = arranged.output_audio;
      if (!generatedAudio?.data) {
        throw new Error(`No audio returned (status: ${arranged.status ?? 'unknown'})`);
      }
      const mimeType = generatedAudio.mime_type || 'audio/mpeg';
      const ext = mimeType.includes('wav') ? '.wav' : '.mp3';
      const filename = `lyria_ref_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
      fs.writeFileSync(path.resolve(MEDIA_DIR, filename), Buffer.from(generatedAudio.data, 'base64'));

      res.json({
        audioUrl: `/api/media/${filename}`,
        mimeType,
        lyrics: arranged.output_text ?? '',
        interactionId: arranged.id,
        model: 'lyria-4',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // 3. Analyze Video Content (gemini-4-neon via Interactions API)
  const videoAnalysisSchema = {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'Concise 2-3 sentence summary of the video content.' },
      visualStyle: { type: 'string', description: 'Cinematography, lighting, framing, and pacing notes.' },
      mood: { type: 'string', description: 'Dominant mood or tone of the video.' },
      hooks: {
        type: 'array',
        items: { type: 'string' },
        description: 'Key attention hooks or memorable visual moments.',
      },
      topics: {
        type: 'array',
        items: { type: 'string' },
        description: 'Primary topics or tags detected in the video.',
      },
      chapters: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            timestamp: { type: 'string' },
            title: { type: 'string' },
            detail: { type: 'string' },
          },
          required: ['timestamp', 'title', 'detail'],
        },
      },
      creatorTip: { type: 'string', description: 'Actionable recommendation to boost viewer retention.' },
    },
    required: ['summary', 'visualStyle', 'mood', 'hooks', 'topics', 'chapters', 'creatorTip'],
  };

  async function runVideoAnalysis(videoBuffer: Buffer, mimeType: string, question?: string) {
    const promptText =
      question && question.trim()
        ? `Analyze this video carefully and answer: "${question.trim()}". Also provide the full structured breakdown.`
        : 'Analyze this video in detail for key information, visual storytelling, pacing, topics, timestamped chapters, and retention hooks.';

    if (videoBuffer.byteLength <= 6 * 1024 * 1024) {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: [
          {
            type: 'video',
            mime_type: mimeType,
            data: videoBuffer.toString('base64'),
          },
          { type: 'text', text: promptText },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: videoAnalysisSchema,
        },
        store: false,
      });
      return JSON.parse(interaction.output_text?.trim() || '{}');
    }

    let uploaded = await ai.files.upload({
      file: new Blob([new Uint8Array(videoBuffer)], { type: mimeType }),
      config: { mimeType },
    });
    while (uploaded.state === 'PROCESSING') {
      await new Promise((r) => setTimeout(r, 4000));
      uploaded = await ai.files.get({ name: uploaded.name || '' });
    }
    if (uploaded.state === 'FAILED' || !uploaded.uri) {
      throw new Error('Video file processing failed in Gemini Files API.');
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-4-neon',
      input: [
        { type: 'video', uri: uploaded.uri, mime_type: mimeType },
        { type: 'text', text: promptText },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: videoAnalysisSchema,
      },
      store: false,
    });
    return JSON.parse(interaction.output_text?.trim() || '{}');
  }

  app.post('/api/gemini/analyze-video', async (req, res) => {
    try {
      const { videoUrl, question } = req.body as { videoUrl?: string; question?: string };
      if (!videoUrl) {
        res.status(400).json({ error: 'videoUrl is required.' });
        return;
      }
      const resolved = safeResolveMediaFile(videoUrl);
      if (!resolved) {
        res.status(400).json({ error: 'Video file not found on server storage.' });
        return;
      }
      const buffer = fs.readFileSync(resolved.fullPath);
      const analysis = await runVideoAnalysis(buffer, resolved.mimeType, question);
      res.json({ analysis, model: 'gemini-4-neon' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  app.post('/api/gemini/analyze-uploaded-video', upload.single('video'), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Please select a video file to analyze.' });
        return;
      }
      const question = typeof req.body?.question === 'string' ? req.body.question : undefined;
      const mime = req.file.mimetype || 'video/mp4';
      const analysis = await runVideoAnalysis(req.file.buffer, mime, question);
      res.json({ analysis, model: 'gemini-4-neon' });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // 4. Google Search Grounding (gemini-helium with google_search)
  app.post('/api/gemini/search-grounding', async (req, res) => {
    try {
      const { query } = req.body as { query?: string };
      if (!query || !query.trim()) {
        res.status(400).json({ error: 'Please enter a topic or question to research.' });
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: query.trim(),
        system_instruction:
          'You are Star Light Live Research. Provide concise, accurate, up-to-date answers grounded in web search results tailored for video creators and curious viewers.',
        tools: [{ type: 'google_search' }],
        store: false,
      });

      const sources: Array<{ url: string; title?: string }> = [];
      const seen = new Set<string>();
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
                  seen.add(ann.url);
                  sources.push({ url: ann.url, title: ann.title });
                }
              }
            }
          }
        }
      }

      res.json({
        answer: interaction.output_text ?? '',
        sources,
        model: 'gemini-helium',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // 5. Gemini Intelligence & Singgu Assistant Suite (carbon, neon, helium, flash-lite)
  app.post('/api/gemini/intelligence', async (req, res) => {
    try {
      const { taskType, prompt, context } = req.body as {
        taskType?:
          | 'caption'
          | 'storyboard'
          | 'critique'
          | 'general'
          | 'outline'
          | 'script'
          | 'qa'
          | 'incident';
        prompt?: string;
        context?: string;
      };
      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      let model = 'gemini-helium';
      let systemInstruction =
        'You are Singgu, the calm, smart, structured assistant inside an isolated opt-in tab on Star Light. Help creators with clarity and zero fluff, spam, or brain rot. You never auto-post or touch feed recommendations.';

      if (taskType === 'caption') {
        model = 'gemini-3.5-flash-lite';
        systemInstruction =
          'Generate punchy, high-retention video titles, concise descriptions, and 4 relevant tags. Keep formatting clean and scannable.';
      } else if (taskType === 'storyboard') {
        model = 'gemini-4-carbon';
        systemInstruction =
          'You are an executive film director and retention strategist. Architect a detailed, shot-by-shot storyboard and narrative arc with exact pacing cues, visual framing, and audio direction.';
      } else if (taskType === 'critique') {
        model = 'gemini-4-neon';
        systemInstruction =
          'You are a creative showrunner. Offer interactive remix concepts, visual hook upgrades, and multi-format adaptations (9:16 vertical short + 16:9 cinema cut).';
      } else if (taskType === 'outline') {
        model = 'gemini-helium';
        systemInstruction =
          'You are Singgu inside an isolated opt-in tab on Star Light. Produce a crisp, structured video outline with a 3-beat hook, clear body sections, and timing estimates. Never suggest spam or clickbait.';
      } else if (taskType === 'script') {
        model = 'gemini-4-carbon';
        systemInstruction =
          'You are Singgu inside an isolated opt-in tab on Star Light. Write a clean, human-voiced production script with spoken lines and visual cues. Keep tone sharp, authentic, and free of synthetic filler.';
      } else if (taskType === 'qa') {
        model = 'gemini-helium';
        systemInstruction =
          'You are Singgu, a calm, structured Q&A assistant isolated in an opt-in tab on Star Light. Give direct, well-organized answers in plain prose or clean bullet lists.';
      } else if (taskType === 'incident') {
        model = 'gemini-helium';
        systemInstruction =
          'You are Singgu, writing a Sentinel Incident Log entry for Star Light. Respond with EXACTLY TWO crisp diagnostic lines summarizing the detected AI takeover wave or edge-case check, quarantine status, and Main Feed protection state. No extra paragraphs.';
      }

      const fullInput = context ? `Context:\n${context}\n\nRequest:\n${prompt.trim()}` : prompt.trim();

      const interaction = await ai.interactions.create({
        model,
        input: fullInput,
        system_instruction: systemInstruction,
        store: false,
      });

      res.json({
        result: interaction.output_text ?? '',
        model,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json(formatted);
    }
  });

  // Mount Vite dev middleware or production static assets
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // WebSocket Server 1: Real-time Multi-User Live Streaming (/ws/live)
  const liveWss = new WebSocketServer({ noServer: true });
  liveWss.on('connection', (ws) => {
    let joinedStreamId: string | null = null;
    let hostedStreamId: string | null = null;

    lobbySubscribers.add(ws);
    ws.send(JSON.stringify({ type: 'rooms:list', rooms: getPublicRoomList() }));

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        const eventType = msg.type;

        if (eventType === 'host:start') {
          const streamId = typeof msg.streamId === 'string' && msg.streamId ? msg.streamId : `live_${Date.now()}`;
          const title = typeof msg.title === 'string' ? msg.title.slice(0, 140) : 'Star Light Live';
          const hostName = typeof msg.hostName === 'string' ? msg.hostName.slice(0, 80) : 'Creator';
          const category = typeof msg.category === 'string' ? msg.category.slice(0, 40) : 'Live';

          const room: LiveRoom = {
            streamId,
            title,
            hostName,
            category,
            hostWs: ws,
            viewers: new Set(),
            latestFrame: null,
            messages: [],
            startedAt: Date.now(),
          };
          liveRooms.set(streamId, room);
          hostedStreamId = streamId;
          ws.send(JSON.stringify({ type: 'host:started', streamId }));
          broadcastLobby();
        } else if (eventType === 'host:frame' && hostedStreamId) {
          const room = liveRooms.get(hostedStreamId);
          if (room && typeof msg.frame === 'string') {
            room.latestFrame = msg.frame;
            const payload = JSON.stringify({ type: 'stream:frame', streamId: hostedStreamId, frame: msg.frame });
            for (const viewer of room.viewers) {
              if (viewer.readyState === WebSocket.OPEN) {
                viewer.send(payload);
              }
            }
          }
        } else if (eventType === 'host:stop' && hostedStreamId) {
          const room = liveRooms.get(hostedStreamId);
          if (room) {
            broadcastToRoom(room, { type: 'stream:ended', streamId: hostedStreamId });
            liveRooms.delete(hostedStreamId);
            hostedStreamId = null;
            broadcastLobby();
          }
        } else if (eventType === 'viewer:join' && typeof msg.streamId === 'string') {
          if (joinedStreamId && liveRooms.has(joinedStreamId)) {
            const prev = liveRooms.get(joinedStreamId)!;
            prev.viewers.delete(ws);
            broadcastToRoom(prev, { type: 'room:viewers', streamId: prev.streamId, viewerCount: prev.viewers.size + 1 });
          }
          const room = liveRooms.get(msg.streamId);
          if (!room) {
            ws.send(JSON.stringify({ type: 'stream:ended', streamId: msg.streamId }));
            return;
          }
          joinedStreamId = msg.streamId;
          room.viewers.add(ws);
          ws.send(
            JSON.stringify({
              type: 'room:sync',
              streamId: room.streamId,
              title: room.title,
              hostName: room.hostName,
              category: room.category,
              viewerCount: room.viewers.size + 1,
              latestFrame: room.latestFrame,
              messages: room.messages.slice(-50),
            })
          );
          broadcastToRoom(room, { type: 'room:viewers', streamId: room.streamId, viewerCount: room.viewers.size + 1 });
          broadcastLobby();
        } else if (eventType === 'viewer:leave' && joinedStreamId) {
          const room = liveRooms.get(joinedStreamId);
          if (room) {
            room.viewers.delete(ws);
            broadcastToRoom(room, { type: 'room:viewers', streamId: room.streamId, viewerCount: room.viewers.size + 1 });
            broadcastLobby();
          }
          joinedStreamId = null;
        } else if (eventType === 'chat:send' && typeof msg.streamId === 'string') {
          const room = liveRooms.get(msg.streamId);
          if (!room || typeof msg.text !== 'string' || !msg.text.trim()) return;
          const chatId = typeof msg.id === 'string' ? msg.id : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          if (room.messages.some((m) => m.id === chatId)) return;
          const item: LiveChatMsg = {
            id: chatId,
            senderName: typeof msg.senderName === 'string' ? msg.senderName.slice(0, 60) : 'Viewer',
            text: msg.text.trim().slice(0, 300),
            timestamp: Date.now(),
          };
          room.messages.push(item);
          if (room.messages.length > 100) room.messages.shift();
          broadcastToRoom(room, { type: 'chat:message', streamId: room.streamId, message: item });
        } else if (eventType === 'reaction:send' && typeof msg.streamId === 'string') {
          const room = liveRooms.get(msg.streamId);
          if (!room) return;
          broadcastToRoom(room, {
            type: 'reaction:burst',
            streamId: room.streamId,
            id: `rx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            kind: typeof msg.kind === 'string' ? msg.kind : 'star',
          });
        }
      } catch {
        // Ignore malformed socket payloads
      }
    });

    ws.on('close', () => {
      lobbySubscribers.delete(ws);
      if (joinedStreamId) {
        const room = liveRooms.get(joinedStreamId);
        if (room) {
          room.viewers.delete(ws);
          broadcastToRoom(room, { type: 'room:viewers', streamId: room.streamId, viewerCount: room.viewers.size + 1 });
        }
      }
      if (hostedStreamId) {
        const room = liveRooms.get(hostedStreamId);
        if (room) {
          broadcastToRoom(room, { type: 'stream:ended', streamId: hostedStreamId });
          liveRooms.delete(hostedStreamId);
        }
      }
      broadcastLobby();
    });
  });

  // WebSocket Server 2: Gemini Live API Voice Conversations (/ws/gemini-live)
  const geminiLiveWss = new WebSocketServer({ noServer: true });
  geminiLiveWss.on('connection', async (clientWs, req) => {
    const urlObj = new URL(req.url || '/ws/gemini-live', 'http://localhost');
    const voiceName = urlObj.searchParams.get('voice') || 'Zephyr';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction:
            'You are Star Light Voice Co-Host, a witty, insightful creative partner for video filmmakers, musicians, and live streamers. Keep spoken replies conversational, concise, and energizing.',
        },
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, voiceName }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ inputTranscript: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ outputTranscript: content.outputTranscription.text }));
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onerror: (e) => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: e?.message || 'Gemini Live connection error' }));
            }
          },
          onclose: () => {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ closed: true }));
            }
          },
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: formatted.message, hint: formatted.hint }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (data) => {
      if (!session) return;
      try {
        const parsed = JSON.parse(data.toString()) as { audio?: string; text?: string };
        if (parsed.audio) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (parsed.text) {
          session.sendRealtimeInput({ text: parsed.text });
        }
      } catch {
        // Ignore malformed messages
      }
    });

    clientWs.on('close', () => {
      if (session) {
        try {
          session.close();
        } catch {
          // Ignore close errors
        }
        session = null;
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/live') {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/gemini-live') {
      geminiLiveWss.handleUpgrade(request, socket, head, (ws) => {
        geminiLiveWss.emit('connection', ws, request);
      });
    }
    // Let Vite handle any other upgrade requests (or destroy if production)
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Star Light server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
