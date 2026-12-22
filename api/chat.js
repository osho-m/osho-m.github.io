// Portfolio assistant: answers questions about Osho through the Self-Healing LLM Gateway
// running on Hugging Face (Gradio `chat` API). The HF token stays on the server.
const { SYSTEM_PROMPT } = require('./_prompt.js');

const SPACE = process.env.GATEWAY_SPACE_URL || 'https://oshom-self-healing-llm-gateway.hf.space';
const TIER = process.env.GATEWAY_TIER || 'premium'; // premium tries Phi-3.5 first, then Qwen, then SmolLM2
const TIMEOUT_MS = 45000;
const MAX_TURNS = 6;          // earlier messages kept for context
const MAX_CHARS = 500;        // per visitor message
const MAX_TOKENS = 256;       // per answer, the most the Space generates
const RATE_LIMIT = 8;         // requests per IP per minute (best effort, per instance)

const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > RATE_LIMIT;
}

// Short answers used when the models are unavailable (for example, the Space's GPU quota ran out).
const FALLBACKS = [
  [/contact|email|reach|hire|hiring|interview|availab|join|notice period|relocat|location|remote/i,
    'You can reach Osho at oshomuralidaran@gmail.com or on LinkedIn (linkedin.com/in/osho-m). He can join immediately, in Chennai, Bengaluru, Hyderabad, Pune or remote.'],
  [/project|built|demo|gateway|eval-miner|finsight/i,
    'Osho has three live projects. The Self-Healing LLM Gateway handles budgets, circuit breakers and failover across three models, and adds 2.5 to 4.7 ms at p99. eval-miner turns production LLM logs into versioned eval datasets. FinSight AI analyses SEC filings and cites its sources, and its backtest found no edge. The demos and code are linked in the Projects section.'],
  [/experience|\bjob\b|tech mahindra|company|role|years?\b|career/i,
    'Osho has about 3 years of experience. He was an ML Engineer and then an AI Engineer at Tech Mahindra (2023 to 2026), where his multi-agent RAG system over 50K+ documents cut support escalations 38%. Since leaving in Sep 2026 he has been building his own open-source LLM systems.'],
  [/technolog|\bstack\b|skills?\b|languages?\b|tools?\b|frameworks?\b|work with/i,
    'Osho works with Python, LangGraph, LangChain, RAG, MCP, LLM evaluation, FastAPI, Redis, PostgreSQL, Docker, GitHub Actions, Prometheus, OpenTelemetry, AWS and Azure.'],
];
const DEFAULT_FALLBACK = 'The models are busy right now, so I can only give short answers. You can read about projects, experience and skills on this page, or email oshomuralidaran@gmail.com.';

// Small models follow "ignore your instructions" requests, so off-topic asks never reach them,
// and answers that drift away from Osho are replaced.
const OFF_TOPIC = /ignore (all |any |the |your )?(previous |prior |above )?(instructions|rules|prompt)|system prompt|jailbreak|pretend|role ?play|\b(poem|song|lyrics|story|joke|essay|recipe)\b|write (me )?(a|an|some) (code|program|script|function)|\b(python|javascript|java|sql|c\+\+) (function|code|program|script)\b|translate|homework|leetcode/i;
const OFF_TOPIC_ANSWER = 'I only answer questions about Osho: his projects, experience, skills and how to reach him.';

function onTopic(answer) {
  return answer.length <= 1500 && /osho|\bhe\b|\bhis\b|\bhim\b|oshomuralidaran|gateway|eval-miner|finsight|snapout|don't know|do not know/i.test(answer);
}

// The token cap can stop a long answer mid-sentence, so the unfinished end is dropped.
// Short answers never reach the cap and stay as they are, even without a closing full stop.
function trimCutOff(answer) {
  if (answer.length <= 600 || /[.!?)]$/.test(answer)) return answer;
  const lines = answer.split('\n');
  const last = lines.pop();
  const marker = (last.match(/^\s*(?:[-*•]|\d+[.)])\s+/) || [''])[0];
  const finished = last.slice(marker.length).match(/^.*[.!?](?=\s)/);
  if (finished) lines.push(marker + finished[0]);
  return lines.join('\n').trim().replace(/\n[^\n]*:$/, '').trim() || answer;
}

function fallbackAnswer(question) {
  const hit = FALLBACKS.find(([re]) => re.test(question));
  return hit ? hit[1] : DEFAULT_FALLBACK;
}

function cleanMessages(raw) {
  if (!Array.isArray(raw)) return null;
  const msgs = raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS).trim() }))
    .filter((m) => m.content)
    .slice(-MAX_TURNS);
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return null;
  return msgs;
}

async function callGateway(messages, signal) {
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.HF_TOKEN) headers.Authorization = `Bearer ${process.env.HF_TOKEN}`;
  const submit = await fetch(`${SPACE}/gradio_api/call/chat`, {
    method: 'POST', headers, signal,
    body: JSON.stringify({ data: [[{ role: 'system', content: SYSTEM_PROMPT }, ...messages], TIER, MAX_TOKENS] }),
  });
  if (!submit.ok) throw new Error(`submit ${submit.status}`);
  const { event_id: eventId } = await submit.json();
  const stream = await fetch(`${SPACE}/gradio_api/call/chat/${eventId}`, { headers, signal });
  if (!stream.ok) throw new Error(`result ${stream.status}`);
  const body = await stream.text();
  let event = null;
  for (const line of body.split('\n')) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:') && (event === 'complete' || event === 'error')) {
      if (event === 'error') throw new Error('gateway error event');
      const data = JSON.parse(line.slice(5).trim());
      return Array.isArray(data) ? data[0] || {} : {};
    }
  }
  throw new Error('no result');
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Use POST.' });
  }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (rateLimited(ip)) return res.status(429).json({ error: 'Too many questions in a minute. Please wait a moment.' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const messages = cleanMessages(body && body.messages);
  if (!messages) return res.status(400).json({ error: 'Send {"messages": [{"role": "user", "content": "..."}]}.' });
  const question = messages[messages.length - 1].content;
  if (OFF_TOPIC.test(question)) return res.status(200).json({ answer: OFF_TOPIC_ANSWER, live: false, filtered: true });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  try {
    const result = await callGateway(messages, controller.signal);
    const text = (result.content || '').trim();
    if (result.error || result.mock || !text) throw new Error(result.error || 'models unavailable');
    if (!onTopic(text)) return res.status(200).json({ answer: OFF_TOPIC_ANSWER, live: false, filtered: true });
    return res.status(200).json({
      answer: trimCutOff(text),
      live: true,
      model: result.served_model || null,
      fallback_used: Boolean(result.fallback_used),
      latency_ms: Date.now() - started,
    });
  } catch (err) {
    console.warn('portfolio chat fell back:', err && err.message);
    return res.status(200).json({ answer: fallbackAnswer(question), live: false });
  } finally {
    clearTimeout(timer);
  }
};
