'use strict';

// Build: the loaded build's items for the chosen stage or item set, next to what you copied.
// A row fades when the copied item is already that target, or a rare that scores at least as high.
function scoreOf(bag, slot) {
  const g = bag && bag[slot];
  return g && g.score != null ? g.score : null;
}
function aheadOf(have, want, haveScore, wantScore) {
  if (!have || !want) return false;
  const same = String(have.name || '') === String(want.name || '') && String(have.baseType || '') === String(want.baseType || '');
  if (same) return true;
  if (/unique/i.test(want.rarity || '') || /unique/i.test(have.rarity || '')) return false;
  return haveScore != null && wantScore != null && haveScore >= wantScore;
}

async function renderRecommend() {
  const box = $('#recommendSlots');
  const sections = $('#buildSections');
  if (!box || !state) return;
  const rec = state.buildGear || {};
  const mine = state.equipped || {};
  const src = window.api.pobSource ? await window.api.pobSource() : null;
  if (sections) {
    const bits = [];
    if (src && src.planner && src.stages && src.stages.length > 1) {
      const cur = src.stage;
      for (const st of src.stages) {
        const on = cur !== 'level' && Number(cur) >= st.from && Number(cur) <= st.to;
        bits.push(`<button type="button" data-stage="${st.to}" class="${on ? 'on' : ''}">${esc(st.label)}</button>`);
      }
      bits.push(`<button type="button" data-stage="level" class="${cur === 'level' ? 'on' : ''}">Follow my level</button>`);
    } else if ((state.buildSets || []).length > 1) {
      for (const set of state.buildSets) {
        const on = String(state.buildSet || '') === String(set.id || '');
        bits.push(`<button type="button" data-set="${esc(set.id)}" class="${on ? 'on' : ''}">${esc(set.title)}</button>`);
      }
    }
    sections.innerHTML = bits.join('');
    sections.querySelectorAll('[data-stage]').forEach((b) => b.addEventListener('click', async () => {
      const r = await window.api.setPobStage(b.dataset.stage === 'level' ? 'level' : Number(b.dataset.stage));
      if (r && r.ok) await load();
      else if (r && r.error) sections.insertAdjacentHTML('beforeend', `<span class="note">${esc(r.error)}</span>`);
    }));
    sections.querySelectorAll('[data-set]').forEach((b) => b.addEventListener('click', async () => {
      const r = await window.api.setBuildSet(b.dataset.set);
      if (r && r.ok) await load();
    }));
  }
  if (!Object.keys(rec).length) {
    box.innerHTML = '<tr><td class="dim">No build gear yet. Import a build on My gear. Its items show up here. My gear stays what you copied.</td></tr>';
    return;
  }
  const slots = (state.slots || []).filter((s) => rec[s] || mine[s]);
  const row = (slot) => {
    const want = rec[slot];
    const have = mine[slot];
    const ahead = aheadOf(have, want, scoreOf(state.gearScores, slot), scoreOf(state.buildScores, slot));
    const note = !want ? 'You wear this. The build has nothing in this slot.'
      : !have ? 'Copy what you wear with F2. Upgrades are judged against that item.'
        : ahead ? 'You already match or beat this suggestion.'
          : 'This is the target. Press F2 on a drop to see if it beats what you wear.';
    const mods = want && Array.isArray(want.lines) ? want.lines.filter((l) => l && l.text && !/^(implicit|rune)$/.test(l.tag || '')).slice(0, 4).map((l) => l.text).join(' · ') : '';
    return `<tr class="${ahead ? 'ahead' : ''}">
      <td>${esc(slot)}</td>
      <td>${want ? `<b class="rar-${esc(String(want.rarity || '').toLowerCase())}">${esc(want.name || '')}</b> <span class="dim">${esc(want.baseType && want.baseType !== want.name ? want.baseType : '')}</span>${mods ? `<div class="dim mods-line">${esc(mods)}</div>` : ''}` : '<span class="dim">none</span>'}</td>
      <td>${have ? `<b class="rar-${esc(String(have.rarity || '').toLowerCase())}">${esc(have.name || '')}</b>` : '<span class="dim">nothing copied</span>'}</td>
      <td class="status">${esc(note)}</td>
    </tr>`;
  };
  box.innerHTML = '<tr><th>Slot</th><th>Build</th><th>You wear</th><th></th></tr>' + slots.map(row).join('');
  box.querySelectorAll('.mods-line').forEach((m) => m.addEventListener('click', () => m.classList.toggle('open')));
}

document.querySelector('.tabs button[data-tab="recommend"]').addEventListener('click', () => renderRecommend());
