'use strict';
/* global window, document */

// Currency exchange: poe.ninja's value of everything bulk-traded in your league, the whole numbers
// to type into the in-game Currency Exchange, and a converter ("340 Chaos Orbs is worth about …").
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = (v) => (v == null ? '–' : v >= 100 ? Math.round(v).toLocaleString('en') : String(v));
  let data = null; // the last answer (all rows, unfiltered)
  let loading = null;
  let gen = 0; // goes up when you change game: an answer for the game you left is dropped
  let loadedFor = null; // the game it was loaded for

  async function load(force) {
    if (loading) return loading;
    if (!force && data && data.ok && Date.now() - data.at < 10 * 60000) {
      const had = data;
      const league = await window.api.exchangeLeague().catch(() => had.league);
      if (data === had && league === had.league) return had; // still the league you play
      if (loading) return loading;
    }
    $('#exBody').innerHTML = '<div class="dim"><span class="spinner"></span> Getting prices from poe.ninja…</div>';
    const g = gen;
    loading = window.api.exchangeTable({}).then((d) => { if (g === gen) { data = d; loadedFor = d && d.game; } return d; }).finally(() => { if (g === gen) loading = null; });
    return loading;
  }

  function fillSelects() {
    if (!data || !data.ok) return;
    const top = data.rows.slice(0, 60); // the most traded, in the order poe.ninja ranks them
    const opts = (sel, want) => {
      const keep = sel.value;
      sel.innerHTML = top.map((r) => `<option value="${esc(r.name)}">${esc(r.name)}</option>`).join('');
      sel.value = top.some((r) => r.name === keep) ? keep : (top.find((r) => r.name === want) || top[0] || {}).name || '';
    };
    opts($('#exFrom'), data.game === 'poe1' ? 'Chaos Orb' : 'Exalted Orb');
    opts($('#exTo'), 'Divine Orb');
    calc();
  }

  function calc() {
    if (!data || !data.ok) return;
    const find = (n) => data.rows.find((r) => r.name === n);
    const from = find($('#exFrom').value); const to = find($('#exTo').value);
    const amount = Number($('#exAmount').value);
    const each = (r) => (r && r.each > 0 ? r.each : null);
    const out = amount > 0 && each(from) && each(to) ? (amount * from.each) / to.each : null;
    $('#exOut').textContent = out == null ? '–' : out >= 100 ? Math.round(out).toLocaleString('en') : String(Math.round(out * 100) / 100);
  }

  function render() {
    const body = $('#exBody');
    if (!data) return;
    if (!data.ok) { body.innerHTML = `<div class="note">${esc(data.error || "Couldn't get prices from poe.ninja.")}</div>`; $('#exMeta').textContent = ''; return; }
    const q = $('#exFilter').value.trim().toLowerCase();
    const rows = q ? data.rows.filter((r) => r.name.toLowerCase().includes(q) || String(r.category || '').toLowerCase().includes(q)) : data.rows;
    $('#exMeta').textContent = `${rows.length} of ${data.rows.length} · poe.ninja, ${data.league}`;
    if (!rows.length) { body.innerHTML = '<div class="dim">Nothing matches that filter.</div>'; return; }
    const trend = (c) => (c == null ? '' : `<span class="${c > 0 ? 'pos' : c < 0 ? 'neg' : 'dim'}">${c > 0 ? '+' : ''}${c}%</span>`);
    body.innerHTML = `<table class="rows ex-table"><thead><tr><th>Currency</th><th>${esc(data.unit)} each</th><th>div each</th><th>7 days</th><th title="The whole numbers closest to poe.ninja's rate, for the in-game Currency Exchange">On the exchange</th></tr></thead><tbody>${rows.slice(0, 200).map((r) => `<tr>
      <td>${esc(r.name)}${r.category ? ` <span class="dim small">${esc(r.category)}</span>` : ''}</td>
      <td>${num(r.each)}</td><td>${num(r.eachDiv)}</td><td>${trend(r.change)}</td>
      <td>${r.hint ? esc(r.hint.text) : '<span class="dim">–</span>'}</td></tr>`).join('')}</tbody></table>`;
  }

  async function show(force) {
    await load(force);
    fillSelects();
    render();
  }

  // load when the page is opened (and again for the other game)
  const tabBtn = document.querySelector('.tabs button[data-tab="exchange"]');
  if (tabBtn) tabBtn.addEventListener('click', () => show(false));
  if (window.api.onGameChanged) window.api.onGameChanged(() => { gen++; loading = null; data = null; if ($('#tab-exchange').classList.contains('active')) show(true); });
  $('#exRefresh').addEventListener('click', () => show(true));
  let ft = null;
  $('#exFilter').addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(render, 120); });
  ['#exAmount', '#exFrom', '#exTo'].forEach((s) => $(s).addEventListener(s === '#exAmount' ? 'input' : 'change', calc));
  window.exchangePage = { show, loadedFor: () => loadedFor };
})();
