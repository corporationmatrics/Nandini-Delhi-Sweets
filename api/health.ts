// Vercel serverless version of GET /api/health.
type Res = { status(code: number): Res; json(body: unknown): void };

export default function handler(_req: unknown, res: Res): void {
  res.status(200).json({ ok: true, service: 'MithaiMatrics ERP', aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
}
