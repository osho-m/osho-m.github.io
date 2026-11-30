// Theme toggle (initial theme is set inline in <head> to avoid a flash).
document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
});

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
