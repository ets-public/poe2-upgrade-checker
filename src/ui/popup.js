'use strict';
const root = document.getElementById('root');

// Measure synchronously: requestAnimationFrame doesn't run while the window is
// hidden, which is what stopped the popup from ever showing a second time.
// the whole page (card, margins and all), so nothing is cut off at any text size
const report = () => { const b = root.getBoundingClientRect(); const m = parseFloat(getComputedStyle(document.body).marginBottom) || 0; window.api.resize(Math.ceil(root.offsetTop + b.height + m) + 6); };

// A re-render of the same item (settings changed, Path of Building answered) keeps
// what you had open: More ▾ and any search message (renderComparison shows it again, with
// working buttons). A new item starts fresh.
let shownId = null;
let expanded = false;
window.api.onResult((r) => {
  const id = r && r.item ? r.item.id || r.item.name : null;
  const same = id && id === shownId;
  if (!same) expanded = false;
  shownId = id;
  try {
    window.renderComparison(root, r, { closable: true, onResize: report, expanded, onToggle: (open) => { expanded = open; } });
    appNotes(r);
  } catch (err) {
    root.innerHTML = '<div class="card"><div class="note"></div></div>';
    root.querySelector('.note').textContent = 'Popup error: ' + err.message;
  }
  report();
});

// Under the card: what to do when Path of Building couldn't judge the item (in plain words, with the
// button that fixes it), and a downloaded update to restart into (or a newer release to get).
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function appNotes(r) {
  const card = root.querySelector('.card');
  if (!card || !r) return;
  const act = (a) => `<button class="link" data-fix="${esc(a.id)}">${esc(a.label)}</button>`;
  if (r.pobHelp) {
    const box = document.createElement('div');
    box.className = 'note pob-help';
    box.innerHTML = `${esc(r.pobHelp.text)}<div class="actions">${r.pobHelp.actions.map(act).join('')}</div>`;
    const pob = card.querySelector('.pob');
    if (pob) pob.after(box); else card.querySelector('.actions') ? card.querySelector('.actions').before(box) : card.appendChild(box);
  }
  const u = r.update;
  const offered = r.pobHelp && r.pobHelp.actions.some((a) => a.id === 'restart' || a.id === 'release');
  if (u && !offered) {
    const line = document.createElement('div');
    line.className = 'dim small update-line';
    line.innerHTML = u.state === 'ready'
      ? `Version ${esc(u.version)} is downloaded. ${act({ id: 'restart', label: 'Restart to update' })}`
      : `Version ${esc(u.version)} is out. ${act({ id: 'release', label: 'Get it' })}`;
    card.appendChild(line);
  }
  card.querySelectorAll('[data-fix]').forEach((b) => b.addEventListener('click', () => fix(b, b.dataset.fix)));
}
async function fix(btn, id) {
  if (id === 'restart') { btn.textContent = 'Restarting…'; window.api.updateInstall(); return; }
  if (id === 'download') { btn.textContent = 'Downloading…'; btn.disabled = true; window.api.updateDownload(); return; }
  if (id === 'release') { window.api.updateRelease(); return; }
  if (id === 'reimport') { window.api.openSettingsTab('gear'); return; }
  if (id === 'log') { window.api.openLog(); return; }
  if (id === 'retry') { btn.textContent = 'Starting Path of Building…'; btn.disabled = true; try { await window.api.pobRetry(); } catch (_) { /* the popup redraws with the answer */ } }
}

// mouseenter/mouseleave don't fire on `document`; use the <html> element.
document.documentElement.addEventListener('mouseenter', () => window.api.hover(true));
document.documentElement.addEventListener('mouseleave', () => window.api.hover(false));

// Esc closes the popup only when you've clicked into it (the game keeps Esc otherwise).
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.api.close(); });
