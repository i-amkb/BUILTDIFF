// /api/ai — BuiltDiff AI proxy (Groq)
// Hardened: origin allowlist, server-side token ceiling, reasoning budget,
// input limits, best-effort rate limit, clear errors on empty/truncated output.

const ALLOWED_ORIGINS = [
  'https://built-diff-xi.vercel.app',
  ...(process.env.EXTRA_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
];
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const MODEL = 'openai/gpt-oss-120b';
const HARD_MAX_TOKENS = 4096;      // absolute ceiling = Pro tier. Nobody gets more, whatever the client sends.
const DEFAULT_MAX_TOKENS = 1024;   // if the client sends nothing/garbage
const REASONING_HEADROOM = 1000;   // gpt-oss reasoning tokens count against the limit, so give it room
const MAX_PROMPT_CHARS = 8000;
const MAX_SYSTEM_CHARS = 2000;

// Best-effort limiter. Serverless instances don't share memory, so this slows
// abuse but doesn't stop it. Real limits = auth + a shared store (phase 2).
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some(t => now - t < RATE_WINDOW_MS)) hits.delete(k);
  }
  return recent.length > RATE_MAX;
}

function originAllowed(origin) {
  return ALLOWED_ORIGINS.includes(origin) || DEV_ORIGIN.test(origin);
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;

  // Same-origin browser calls from your own site don't send CORS-relevant cross-origin
  // requests, so only echo the origin back when it's on the allowlist.
  if (origin) {
    if (!originAllowed(origin)) return res.status(403).json({ error: 'Origin not allowed' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) {
    res.setHeader('Retry-After', '30');
    return res.status(429).json({ error: 'Too many requests. Slow down a bit.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return res.status(400).json({ error: 'Invalid JSON' }); }
  }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Empty request body' });

  const { prompt, system } = body;
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ error: 'prompt is required' });
  if (prompt.length > MAX_PROMPT_CHARS) return res.status(413).json({ error: 'Prompt too long' });
  if (system != null && (typeof system !== 'string' || system.length > MAX_SYSTEM_CHARS)) {
    return res.status(413).json({ error: 'System prompt invalid or too long' });
  }

  // Server-side token ceiling — never trust the client's number beyond this.
  let requested = Number(body.max_tokens);
  if (!Number.isFinite(requested) || requested <= 0) requested = DEFAULT_MAX_TOKENS;
  const outputTokens = Math.min(Math.floor(requested), HARD_MAX_TOKENS);

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'Server not configured' });

  try {
    const messages = [];
    if (system && system.trim()) messages.push({ role: 'system', content: system.trim() });
    messages.push({ role: 'user', content: prompt });

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: MODEL,
        messages,
        // Reasoning tokens share this budget, so add headroom on top of the visible-output cap.
        max_completion_tokens: outputTokens + REASONING_HEADROOM,
        reasoning_effort: 'low',     // fitness plans don't need deep reasoning; saves tokens + latency
        include_reasoning: false,    // don't return the reasoning text
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const msg = data?.error?.message || 'AI provider error';
      return res.status(response.status === 429 ? 429 : 502).json({ error: msg });
    }

    const choice = data.choices?.[0];
    const text = choice?.message?.content || '';

    if (!text.trim()) {
      // Empty output = the model burned the budget thinking (finish_reason "length") or returned nothing.
      const why = choice?.finish_reason === 'length'
        ? 'AI ran out of room before answering. Try again.'
        : 'AI returned an empty response. Try again.';
      return res.status(502).json({ error: why });
    }

    return res.status(200).json({
      content: [{ type: 'text', text }],
      truncated: choice?.finish_reason === 'length',
    });
  } catch (err) {
    console.error('ai handler error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};