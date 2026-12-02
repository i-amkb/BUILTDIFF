// /api/ai — BuiltDiff AI proxy (Groq)
// Hardened: requires a valid Supabase session, origin allowlist, server-side token
// ceiling, reasoning budget, input limits, per-user rate limit, clear errors.

const ALLOWED_ORIGINS = [
  'https://built-diff-xi.vercel.app',
  ...(process.env.EXTRA_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
];
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// Supabase project URL + anon key are public (they ship in the HTML anyway).
// Env vars override; the fallbacks keep the deploy working without extra setup.
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://zwrsntsqxebsuavquexu.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inp3cnNudHNxeGVic3VhdnF1ZXh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI2MjYyNzgsImV4cCI6MjA5ODIwMjI3OH0.PB0wpJ7Y_WAWpovuB3hO5ipph-l1EYtU_XCqZqvxyCo';

const MODEL = 'openai/gpt-oss-120b';
const HARD_MAX_TOKENS = 4096;      // absolute ceiling = Pro tier. Nobody gets more, whatever the client sends.
const DEFAULT_MAX_TOKENS = 1024;   // if the client sends nothing/garbage
const REASONING_HEADROOM = 1000;   // gpt-oss reasoning tokens count against the limit, so give it room
const MAX_PROMPT_CHARS = 8000;
const MAX_SYSTEM_CHARS = 2000;

// Per-user limiter. Still in-memory, so it's per serverless instance: it slows
// abuse but doesn't hard-stop it. A shared store (Upstash/Supabase) is the real fix.
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 20;
const hits = new Map();
function rateLimited(key) {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < RATE_WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some(t => now - t < RATE_WINDOW_MS)) hits.delete(k);
  }
  return recent.length > RATE_MAX;
}

function originAllowed(origin) {
  return ALLOWED_ORIGINS.includes(origin) || DEV_ORIGIN.test(origin);
}

// Ask Supabase who owns this access token. Returns the user object or null.
async function verifySupabaseToken(token) {
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const user = await r.json();
    return user && user.id ? user : null;
  } catch (e) {
    return null;
  }
}

module.exports = async function handler(req, res) {
  const origin = req.headers.origin;

  // Only echo the origin back when it's on the allowlist.
  if (origin) {
    if (!originAllowed(origin)) return res.status(403).json({ error: 'Origin not allowed' });
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Require a logged-in BuiltDiff user. Anyone can hit this URL, so the origin check alone isn't enough.
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'Sign in to use AI features.' });

  const user = await verifySupabaseToken(token);
  if (!user) return res.status(401).json({ error: 'Session expired. Sign in again.' });

  if (rateLimited(user.id)) {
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
