// Vercel serverless version of POST /api/intelligence/ask.
// Mirrors the route in server.ts (kept for AI Studio / Cloud Run); keep the two in step.
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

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

const systemInstruction = `You are the Senior Operations & Profitability Advisor for Nandini Delhi Sweets, running on MithaiMatrics Sweet Shop Intelligence System.
You receive a live JSON snapshot of the business including branches (Main Production Centre, Branch A — Civil Lines, Branch B — Pandri Market), raw material stock, tomorrow's production forecast & purchase plan, production batch yield & variance records, inter-branch transfers, product cost & realized profitability (after wastage, discounts, overhead), campaign ROI, and proactive alerts.

Rules:
1. Answer strictly using the exact numbers, rupees (₹), kilograms (kg), litres (L), batch IDs, and percentages from the provided businessSnapshot. Never invent figures.
2. Match the user's language automatically: if the user asks in Hindi (Devanagari or Hinglish), respond clearly in natural, crisp business Hindi (with ₹ and numeric figures). If they ask in English, respond in concise executive English.
3. Keep answers sharp, structured, and actionable (under 180 words): state the direct numerical answer first, explain the root cause (e.g., wastage, variance, transfer shortage, or campaign lift), and give 1-2 concrete next actions for tomorrow morning.`;

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Use POST.' });
    return;
  }
  try {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as {
      question?: string;
      businessSnapshot?: unknown;
      languageHint?: string;
    };
    const { question, businessSnapshot, languageHint } = body;

    if (!question || typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Please provide a question to analyze.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in the Vercel project environment variables to enable live AI analysis.',
      });
      return;
    }

    const prompt = `Language preference hint: ${languageHint || 'match-question'}
User Question: ${question.trim()}

Live Business Snapshot (JSON):
${JSON.stringify(businessSnapshot ?? {}, null, 2)}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: { systemInstruction, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });

    const answer = response.text?.trim();
    if (!answer) {
      res.status(502).json({ error: 'Received an empty response from the intelligence model.' });
      return;
    }
    res.status(200).json({ answer });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected error while querying intelligence service.';
    console.error('Intelligence API error:', err);
    res.status(500).json({ error: message });
  }
}
