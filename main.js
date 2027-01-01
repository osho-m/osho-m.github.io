// Theme toggle (initial theme is set inline in <head> to avoid a flash; dark by default).
const toggle = document.getElementById('theme-toggle');
const meta = document.querySelector('meta[name="theme-color"]');
const syncTheme = () => {
  const dark = document.documentElement.dataset.theme !== 'light';
  toggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
  meta.content = dark ? '#0F172A' : '#F8FAFC';
};
syncTheme();
toggle.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
  syncTheme();
});

// Small screens: the section links drop down under the header.
(() => {
  const btn = document.getElementById('menu-toggle');
  const links = document.getElementById('nav-links');
  if (!btn || !links) return;
  const set = (on) => {
    links.classList.toggle('open', on);
    btn.setAttribute('aria-expanded', String(on));
    btn.setAttribute('aria-label', on ? 'Close menu' : 'Open menu');
  };
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  links.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.nav')) set(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && links.classList.contains('open')) { set(false); btn.focus(); }
  });
})();

// Subtle scroll reveal. Content is visible without JS; reduced motion shows it at once.
const reveals = document.querySelectorAll('.reveal');
if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
  reveals.forEach((el) => el.classList.add('in'));
} else {
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    });
  }, { rootMargin: '0px 0px -8% 0px' });
  reveals.forEach((el) => io.observe(el));
}

// Live status of each Hugging Face Space demo.
const STAGES = {
  RUNNING: ['Demo live', 'live'],
  RUNNING_BUILDING: ['Demo live · updating', 'live'],
  BUILDING: ['Demo building', 'warn'],
  STARTING: ['Demo starting', 'warn'],
  APP_STARTING: ['Demo starting', 'warn'],
  SLEEPING: ['Demo asleep · wakes on visit', 'off'],
  PAUSED: ['Demo paused', 'off'],
};
document.querySelectorAll('[data-space]').forEach(async (badge) => {
  const txt = badge.querySelector('.txt');
  try {
    const res = await fetch(`https://huggingface.co/api/spaces/${badge.dataset.space}`);
    if (!res.ok) throw new Error(res.status);
    const stage = (await res.json()).runtime?.stage || 'UNKNOWN';
    const [label, cls] = STAGES[stage] || [`Demo ${stage.toLowerCase().replace(/_/g, ' ')}`, 'warn'];
    txt.textContent = label;
    badge.classList.add(cls);
  } catch {
    txt.textContent = 'Live demo on Hugging Face';
    badge.classList.add('off');
  }
});

// GitHub contribution calendar (last 12 months).
(async () => {
  const cal = document.getElementById('gh-cal');
  const total = document.getElementById('gh-total');
  if (!cal || !total) return; // not on this page (e.g. blog)
  try {
    const res = await fetch('https://github-contributions-api.jogruber.de/v4/osho-m?y=last');
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    const days = data.contributions || [];
    // Pad the first column so weeks start on Sunday.
    const pad = days.length ? new Date(days[0].date + 'T00:00:00').getDay() : 0;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < pad; i++) frag.appendChild(Object.assign(document.createElement('i'), { style: 'visibility:hidden' }));
    for (const d of days) {
      const cell = document.createElement('i');
      if (d.level) cell.className = 'l' + d.level;
      cell.title = `${d.count} contribution${d.count === 1 ? '' : 's'} on ${d.date}`;
      frag.appendChild(cell);
    }
    cal.appendChild(frag);
    const n = data.total?.lastYear ?? days.reduce((s, d) => s + d.count, 0);
    total.textContent = `${n.toLocaleString()} contributions in the last year`;
  } catch {
    total.innerHTML = 'The contribution calendar didn\'t load. See <a href="https://github.com/osho-m">github.com/osho-m</a>.';
    cal.closest('.gh').hidden = true;
  }
})();

// Portfolio assistant: questions go to /api/chat (a Vercel function that calls the LLM gateway).
(() => {
  const open = document.getElementById('chat-open');
  const panel = document.getElementById('chat-panel');
  const close = document.getElementById('chat-close');
  const log = document.getElementById('chat-log');
  const form = document.getElementById('chat-form');
  if (!open || !form) return; // assistant only lives on the home page
  const input = document.getElementById('chat-input');
  const send = form.querySelector('button[type="submit"]');
  const quick = document.getElementById('chat-quick');
  const history = [];
  let busy = false;

  const show = (on) => {
    panel.hidden = !on;
    open.setAttribute('aria-expanded', String(on));
    if (on) input.focus(); else open.focus();
  };
  open.addEventListener('click', () => show(true));
  close.addEventListener('click', () => show(false));
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') show(false); });

  // On phones the button would cover the hero actions, so it waits until they are scrolled away.
  // (index.html starts it with .at-hero so it does not flash on load; wide screens ignore the class.)
  const heroCta = document.querySelector('.hero .hero-copy');
  if (heroCta && 'IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => open.classList.toggle('at-hero', e.isIntersecting)).observe(heroCta);
  } else {
    open.classList.remove('at-hero');
  }

  const add = (role, text, meta) => {
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    const p = document.createElement('p');
    p.textContent = text;
    div.appendChild(p);
    if (meta) { const m = document.createElement('span'); m.className = 'meta'; m.textContent = meta; div.appendChild(m); }
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  };

  async function ask(question) {
    question = question.trim().slice(0, 500);
    if (!question || busy) return;
    busy = true; send.disabled = true;
    if (quick) quick.remove();
    add('user', question);
    history.push({ role: 'user', content: question });
    const typing = add('bot typing', 'Thinking');
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history.slice(-6) }),
      });
      const data = await res.json().catch(() => ({}));
      typing.remove();
      if (!res.ok) { add('bot', data.error || 'Something went wrong. Please try again.'); history.pop(); return; }
      const model = data.model ? data.model.split('/').pop() : null;
      const meta = data.filtered ? null : data.live
        ? `${model || 'open model'} via gateway · ${(data.latency_ms / 1000).toFixed(1)} s${data.fallback_used ? ' · after failover' : ''}`
        : 'Saved answer · models are busy right now';
      add('bot', data.answer, meta);
      history.push({ role: 'assistant', content: data.answer });
    } catch {
      typing.remove();
      add('bot', 'I couldn\'t reach the assistant. Please email oshomuralidaran@gmail.com instead.');
      history.pop();
    } finally {
      busy = false; send.disabled = false; input.focus();
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); const q = input.value; input.value = ''; ask(q); });
  if (quick) quick.addEventListener('click', (e) => { if (e.target.tagName === 'BUTTON') ask(e.target.textContent); });
})();

const copyrightYear = document.getElementById('copyright-year');
if (copyrightYear) copyrightYear.textContent = new Date().getFullYear();
const portfolioChat = document.getElementById('chat-open');
if (portfolioChat) {
  const updateChatSize = () => portfolioChat.classList.toggle('compact', window.scrollY > 100);
  updateChatSize();
  window.addEventListener('scroll', updateChatSize, { passive: true });
}
