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
    total.innerHTML = 'Contribution calendar unavailable. See <a href="https://github.com/osho-m">github.com/osho-m</a>.';
    cal.closest('.gh').hidden = true;
  }
})();
