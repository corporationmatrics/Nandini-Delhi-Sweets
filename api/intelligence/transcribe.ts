// Vercel serverless version of POST /api/intelligence/transcribe.
// Mirrors the route in server.ts (kept for AI Studio / Cloud Run); keep the two in step.
// Vercel caps request bodies at about 4.5 MB, which fits short voice clips.
import { GoogleGenAI } from '@google/genai';

type Req = { method?: string; body?: unknown };
type Res = {
  status(code: number): Res;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
};

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
}

const ALLOWED_MIMES = new Set([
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

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Use POST.' });
    return;
  }
  try {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as {
      audioBase64?: string;
      mimeType?: string;
      languageHint?: string;
    };
    const { audioBase64, mimeType, languageHint } = body;

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio data is required for transcription.' });
      return;
    }

    const normalizedMime = (mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_MIMES.has(normalizedMime)) {
      res.status(400).json({ error: `Unsupported audio format: ${normalizedMime}` });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in the Vercel project environment variables to transcribe recorded audio.',
      });
      return;
    }

    const transcribePrompt = `Transcribe this spoken business query accurately as plain text only (no timestamps or commentary). Language hint: ${languageHint || 'English or Hindi'}. Context: Indian sweet shop ERP terms such as profitability, waste levels, Kaju Katli, Gulab Jamun, Rasgulla, Motichoor Ladoo, Khoya, Ghee, Pandri Market, Civil Lines.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: { parts: [{ inlineData: { mimeType: normalizedMime, data: audioBase64 } }, { text: transcribePrompt }] },
    });

    const transcript = response.text?.trim();
    if (!transcript) {
      res.status(422).json({ error: 'No speech was detected in the audio clip. Please try speaking closer to the microphone.' });
      return;
    }
    res.status(200).json({ transcript });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error while transcribing audio.';
    console.error('Transcription API error:', err);
    res.status(500).json({ error: message });
  }
}
