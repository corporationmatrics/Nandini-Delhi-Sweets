import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'MithaiMatrics ERP' });
  });

  app.post('/api/intelligence/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType, languageHint } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        languageHint?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'Audio data is required for transcription.' });
        return;
      }

      const normalizedMime = (mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
      const allowedMimes = new Set([
        'audio/webm',
        'audio/ogg',
        'audio/wav',
        'audio/wave',
        'audio/mp3',
        'audio/mpeg',
        'audio/mp4',
        'audio/x-m4a',
        'audio/m4a',
      ]);
      if (!allowedMimes.has(normalizedMime)) {
        res.status(400).json({ error: `Unsupported audio format: ${normalizedMime}` });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to transcribe recorded audio files.',
        });
        return;
      }

      const audioPart = {
        inlineData: {
          mimeType: normalizedMime,
          data: audioBase64,
        },
      };

      const transcribePrompt = `Transcribe this spoken business query accurately as plain text only (no timestamps or commentary). Language hint: ${languageHint || 'English or Hindi'}. Context: Indian sweet shop ERP terms such as profitability, waste levels, Kaju Katli, Gulab Jamun, Rasgulla, Motichoor Ladoo, Khoya, Ghee, Pandri Market, Civil Lines.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: { parts: [audioPart, { text: transcribePrompt }] },
      });

      const transcript = response.text?.trim();
      if (!transcript) {
        res.status(422).json({ error: 'No speech was detected in the audio clip. Please try speaking closer to the microphone.' });
        return;
      }

      res.json({ transcript });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected error while transcribing audio.';
      console.error('Transcription API error:', err);
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/intelligence/ask', async (req, res) => {
    try {
      const { question, businessSnapshot, languageHint } = req.body as {
        question?: string;
        businessSnapshot?: unknown;
        languageHint?: string;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Please provide a question to analyze.' });
        return;
      }

      const ai = createGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable live AI analysis.',
        });
        return;
      }

      const systemInstruction = `You are the Senior Operations & Profitability Advisor for Nandini Delhi Sweets, running on MithaiMatrics Sweet Shop Intelligence System.
You receive a live JSON snapshot of the business including branches (Main Production Centre, Branch A — Civil Lines, Branch B — Pandri Market), raw material stock, tomorrow's production forecast & purchase plan, production batch yield & variance records, inter-branch transfers, product cost & realized profitability (after wastage, discounts, overhead), campaign ROI, and proactive alerts.

Rules:
1. Answer strictly using the exact numbers, rupees (₹), kilograms (kg), litres (L), batch IDs, and percentages from the provided businessSnapshot. Never invent figures.
2. Match the user's language automatically: if the user asks in Hindi (Devanagari or Hinglish), respond clearly in natural, crisp business Hindi (with ₹ and numeric figures). If they ask in English, respond in concise executive English.
3. Keep answers sharp, structured, and actionable (under 180 words): state the direct numerical answer first, explain the root cause (e.g., wastage, variance, transfer shortage, or campaign lift), and give 1-2 concrete next actions for tomorrow morning.`;

      const prompt = `Language preference hint: ${languageHint || 'match-question'}
User Question: ${question.trim()}

Live Business Snapshot (JSON):
${JSON.stringify(businessSnapshot ?? {}, null, 2)}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const answer = response.text?.trim();
      if (!answer) {
        res.status(502).json({ error: 'Received an empty response from the intelligence model.' });
        return;
      }

      res.json({ answer });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected error while querying intelligence service.';
      console.error('Intelligence API error:', err);
      res.status(500).json({ error: message });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const compressibleExt = new Set(['.js', '.css', '.html', '.svg', '.json']);
    const mimeByExt: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.svg': 'image/svg+xml',
      '.json': 'application/json; charset=utf-8',
    };

    app.use((req, res, next) => {
      if (req.method !== 'GET' || !String(req.headers['accept-encoding'] || '').includes('gzip')) {
        next();
        return;
      }
      const cleanPath = req.path === '/' ? '/index.html' : req.path;
      const ext = path.extname(cleanPath).toLowerCase();
      if (!compressibleExt.has(ext)) {
        next();
        return;
      }
      const fullPath = path.resolve(distPath, `.${cleanPath}`);
      if (!fullPath.startsWith(distPath) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        next();
        return;
      }
      const raw = fs.readFileSync(fullPath);
      zlib.gzip(raw, (err, zipped) => {
        if (err) {
          next();
          return;
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Type', mimeByExt[ext] || 'application/octet-stream');
        res.setHeader(
          'Cache-Control',
          cleanPath.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache'
        );
        res.send(zipped);
      });
    });

    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MithaiMatrics server running at http://localhost:${PORT}`);
  });
}

startServer();
