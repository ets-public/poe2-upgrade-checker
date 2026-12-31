'use strict';

// The trade site: its data (stats, items, leagues), searching it within its rate limits, and opening
// the results.
const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, net, shell } = require('electron');
const trade = require('../core/trade');
const priceSteps = require('../core/pricesteps');
const ninjaLib = require('../core/ninja');

module.exports = function (C) {
  // ---------- trade search ----------

  // an identifiable User-Agent, as GGG and poe.ninja ask of tools
  const UA = `PoE-Upgrade-Checker/${app.getVersion()} (contact: support@poe2upgrade.com)`;
  // pathofexile.com pages the app opens (search fallback, sign-in) share this
  // cookie store, so if you sign in, searches and "Travel to hideout" use it.
  const POE_PARTITION = 'persist:poe';

  async function getJson(url) {
    const res = await net.fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} from ${url}`);
    return res.json();
  }

  const tradeDataBy = {};
  // one load per game at a time: at start-up the warm-up, the settings window and an early F2 can all
  // ask before the first has finished (each would parse the multi-MB cache, or download it all again)
  const tradeLoads = {};
  function loadTradeData(force) {
    const key = C.tg() + (force ? ':force' : '');
    if (tradeLoads[key]) return tradeLoads[key];
    const p = loadTradeDataNow(force).finally(() => { if (tradeLoads[key] === p) delete tradeLoads[key]; });
    tradeLoads[key] = p;
    return p;
  }
  const tradeFailedAt = {}; // game -> when the last download failed: not tried on every F2 while the site is down
  async function loadTradeDataNow(force) {
    const game = C.tg();
    let tradeData = tradeDataBy[game];
    const cacheFile = path.join(app.getPath('userData'), game === 'poe2' ? 'trade-cache.json' : `trade-cache-${game}.json`);
    const DAY = 24 * 3600 * 1000;
    if (!force && !tradeData) {
      try { tradeData = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (_) { tradeData = null; }
    }
    // leagues change at a league start: check them every hour, not once a day with the stats
    if (!force && tradeData && tradeData.stats && Date.now() - tradeData.fetchedAt <= DAY && Date.now() - (tradeData.leaguesAt || tradeData.fetchedAt) > 3600 * 1000) {
      try {
        const leagues = await getJson(trade.apiUrl(game, 'data/leagues'));
        if (leagues && Array.isArray(leagues.result) && leagues.result.length) { tradeData.leagues = leagues; tradeData.leaguesAt = Date.now(); try { fs.writeFileSync(cacheFile, JSON.stringify({ ...tradeData, index: undefined, indexOf: undefined })); } catch (_) { /* ignore */ } }
      } catch (_) { tradeData.leaguesAt = Date.now(); /* offline: try again in an hour */ }
    }
    const old = !(tradeData && tradeData.stats) || !(Date.now() - tradeData.fetchedAt <= DAY); // also a cache without a date
    const waiting = tradeData && tradeData.stats && Date.now() - (tradeFailedAt[game] || 0) < 10 * 60000;
    if (force || (old && !waiting)) {
      try {
        const [stats, filters, leagues] = await Promise.all([
          getJson(trade.apiUrl(game, 'data/stats')),
          getJson(trade.apiUrl(game, 'data/filters')).catch(() => null),
          getJson(trade.apiUrl(game, 'data/leagues')).catch(() => null),
        ]);
        // a failed or empty filters / leagues fetch must not replace good cached ones (no leagues = 'Standard' prices)
        const m = priceSteps.mergeTradeData(tradeData, { stats, filters, leagues }, Date.now());
        if (m.keptFilters) C.log('trade data: the filters did not load, keeping the earlier ones');
        if (m.keptLeagues) C.log('trade data: the leagues did not load, keeping the earlier ones');
        tradeData = m.data;
        delete tradeFailedAt[game];
        try { fs.writeFileSync(cacheFile, JSON.stringify(tradeData)); } catch (_) { /* ignore */ }
      } catch (err) {
        tradeFailedAt[game] = Date.now();
        // Offline or the site is down: keep using an older cache if we have one.
        if (!tradeData || !tradeData.stats) throw err;
      }
    }
    if (!tradeData.index || tradeData.indexOf !== tradeData.stats) { tradeData.index = trade.buildStatIndex(tradeData.stats); tradeData.indexOf = tradeData.stats; }
    tradeDataBy[game] = tradeData;
    return tradeData;
  }

  ipcMain.handle('trade:data', async (_e, force) => {
    try {
      const d = await loadTradeData(force);
      const leagues = ((d.leagues && d.leagues.result) || [])
        .filter(leagueOfGame)
        .map((l) => l.id);
      const statTexts = Array.from(new Set(d.index.all.map((e) => e.text)));
      return { ok: true, leagues, statTexts, lastItem: C.lastItem };
    } catch (err) {
      return { ok: false, error: String(err.message || err), lastItem: C.lastItem };
    }
  });

  ipcMain.handle('find:rows', (_e, target) => {
    const item = C.resolveItem(target);
    const musthave = require('../core/musthave');
    return item ? { item: JSON.parse(JSON.stringify(item)), rows: trade.statSources(item), mustSlot: musthave.slotKey(item, target) } : { item: null, rows: [], mustSlot: '' };
  });

  ipcMain.handle('items:recent', () => Array.from(C.recentItems.values()).filter((i) => !i.game || i.game === C.tg()).reverse().slice(0, 8)
    .map((i) => ({ id: i.id, name: i.name, itemClass: i.itemClass, copiedAt: i.copiedAt })));

  ipcMain.on('open:url', (_e, url) => {
    // build sites, for "Find a league starter" on Build & stats
    const buildSite = typeof url === 'string' && /^https:\/\/(poe\.ninja\/poe2\/builds|mobalytics\.gg\/poe-2\/tier-list)$/.test(url);
    // the community Discord (the site redirects to the current invite) and the Ko-fi support page
    const community = url === 'https://poe2upgrade.com/discord' || url === 'https://ko-fi.com/akwhitesoftware';
    if (trade.isTradePage(url) || ninjaLib.isInfoPage(url) || buildSite || community) shell.openExternal(url);
  });

  // ---------- poe.ninja prices (currency, gems, maps, divination cards, uniques...) ----------
  // ---------- map / waystone check ----------
  ipcMain.handle('trade:search', C.inGame(async (_e, req) => {
    if (!req || typeof req !== 'object') return { ok: false, error: 'Bad search request.' };
    const item = C.resolveItem(req.target || req.slot);
    if (!item) return { ok: false, error: 'No item for that slot.' };
    let d;
    try { d = await loadTradeData(false); } catch (err) {
      return { ok: false, error: 'Could not load trade site data: ' + (err.message || err) };
    }
    const armourOrWeapon = ['Weapon', 'Offhand', 'Helmet', 'Body Armour', 'Gloves', 'Boots'].includes(item.slot);
    const { body, unmatched, excluded } = trade.buildQuery(priceSteps.cleanPicks(req.picks), {
      itemClass: item.itemClass, baseType: item.baseType, matchBase: !!req.matchBase,
      status: trade.STATUSES.includes(req.status) ? req.status : C.store.settings.status, statIndex: d.index, filtersData: d.filters,
      ignoreRules: C.ignoreRules(),
      preferLocal: armourOrWeapon,
    });
    if (!C.sameGame()) return C.SWITCHED();
    if (req.league && leagueOk(d, req.league)) C.setGameSetting('league', req.league);
    if (trade.STATUSES.includes(req.status)) C.store.setSetting('status', req.status);
    if (req.budget !== undefined) C.setGameSetting('budget', req.budget);
    await C.refreshDivineRate(false);
    const budget = C.budgetNow(req.budget !== undefined ? req.budget : C.store.settings.budget);
    trade.applyBudget(body, budget, C.tg());
    const r = await runSearch(pickLeague(d, req.league), body, 'custom');
    if (r.ok) await openIfAny(r, { item, mode: 'custom', title: `Custom search: ${item.name}`, body, searchKey: searchKey(body) });
    return { ...r, unmatched, excluded, budget: trade.budgetLabel(budget, C.tg()), item: item.name };
  }));

  // PoE2's leagues are realm "poe2"; PoE1's (on its own trade API) "pc", or none
  function leagueOfGame(l) { const realm = C.G().trade.realm; return realm ? (!l.realm || l.realm === realm) : (!l.realm || l.realm === 'pc'); }
  const leagueIds = (d) => ((d && d.leagues && d.leagues.result) || []).filter(leagueOfGame).map((l) => l.id);
  // private leagues ("Name (PL12345)") are never in the trade site's public list
  const isPrivateLeague = (l) => /\(PL\d+\)\s*$/.test(String(l || ''));
  // a league that belongs to this game (or we can't tell): the other game's never is
  function leagueOk(d, l) { const ids = leagueIds(d); return !!l && (!ids.length || ids.includes(l) || isPrivateLeague(l)); }
  function pickLeague(d, wanted) {
    const ids = leagueIds(d);
    if (wanted && leagueOk(d, wanted)) return wanted;
    if (C.store.settings.league && leagueOk(d, C.store.settings.league)) return C.store.settings.league;
    // Usually the current challenge league comes first; skip hardcore/standard if possible.
    return ids.find((id) => !/hardcore|standard|ssf|solo|ruthless/i.test(id)) || ids[0] || 'Standard';
  }

  // Rate limits the trade site reports, e.g. "5:10:60,15:60:300" (hits:seconds:ban)
  // with the current state "1:10:0,1:60:0". Returns true if we're close to a limit.
  function nearRateLimit(headers) {
    try {
      const rules = String(headers.get('x-rate-limit-ip') || '').split(',').filter(Boolean);
      const state = String(headers.get('x-rate-limit-ip-state') || '').split(',').filter(Boolean);
      return rules.some((r, i) => {
        const max = Number(r.split(':')[0]); const used = Number((state[i] || '0').split(':')[0]);
        return max && used >= max - 1;
      });
    } catch (_) { return false; }
  }

  // ---------- search rate limiting ----------
  // The trade site allows only a few searches per 10 s / 60 s / 300 s (it says how many in the
  // x-rate-limit headers) and bans you for a minute when you go over. Every search waits for a
  // free slot instead, keeping one spare, and a 429 blocks searching until the site says so.
  const searchLog = [];
  let searchRules = [[5, 10], [15, 60], [30, 300]]; // safe guesses until the site tells us
  let searchBlockedUntil = 0;
  function learnLimits(get) {
    try {
      const parse = (v) => String(v || '').split(',').filter(Boolean).map((r) => r.split(':').map(Number)).filter((x) => x[0] > 0 && x[1] > 0).map((x) => [x[0], x[1]]);
      const rules = [...parse(get('x-rate-limit-ip')), ...parse(get('x-rate-limit-account'))];
      if (rules.length) searchRules = rules;
      // the site's own count ("3:10:0" = 3 searches in the last 10 s): it includes searches made
      // in your browser and before the app started, which the app's log doesn't know about, so the
      // log is topped up to match (counted from now: a little more careful than the site)
      const now = Date.now();
      for (const [ruleH, stateH] of [['x-rate-limit-ip', 'x-rate-limit-ip-state'], ['x-rate-limit-account', 'x-rate-limit-account-state']]) {
        const rs = parse(get(ruleH));
        const st = String(get(stateH) || '').split(',').filter(Boolean).map((x) => x.split(':').map(Number));
        rs.forEach(([, sec], i) => {
          const [used, , penalty] = st[i] || [];
          if (penalty > 0) searchBlockedUntil = Math.max(searchBlockedUntil, now + penalty * 1000);
          const recent = searchLog.filter((t) => now - t < sec * 1000).length;
          for (let k = recent; k < (used || 0); k++) searchLog.push(now);
        });
      }
      searchLog.sort((x, y) => x - y);
      while (searchLog.length > 200) searchLog.shift();
      const ra = Number(get('retry-after'));
      if (ra > 0) searchBlockedUntil = Math.max(searchBlockedUntil, Date.now() + ra * 1000);
    } catch (_) { /* keep the old rules */ }
  }
  function searchWait() {
    const now = Date.now();
    let wait = Math.max(0, searchBlockedUntil - now);
    for (const [hits, sec] of searchRules) {
      const recent = searchLog.filter((t) => now - t < sec * 1000);
      const room = Math.max(1, hits - 1); // keep one spare for safety
      if (recent.length >= room) wait = Math.max(wait, recent[recent.length - room] + sec * 1000 - now + 250);
    }
    return wait;
  }
  // waits for a slot (up to maxWait ms); false if it would take longer
  async function searchSlot(maxWait = 30000) {
    for (let i = 0; i < 20; i++) {
      const w = searchWait();
      if (!w) {
        searchLog.push(Date.now());
        while (searchLog.length > 200) searchLog.shift();
        return true;
      }
      if (w > maxWait) return false;
      if (w > 1500) C.log(`search: waiting ${Math.round(w / 1000)} s for the trade site rate limit`);
      await new Promise((r) => setTimeout(r, w));
    }
    return false;
  }

  // mustHaveIds is for shrinking, not for the trade site
  function tradeBody(body) {
    if (!body || body.mustHaveIds == null) return body;
    const out = { ...body };
    delete out.mustHaveIds;
    return out;
  }

  async function postSearch(league, body, game) {
    const res = await net.fetch(trade.searchUrl(league, game), {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(tradeBody(body)),
    });
    const json = await res.json().catch(() => ({}));
    learnLimits((h) => res.headers.get(h));
    if (res.status === 429) {
      const wait = res.headers.get('retry-after');
      const err = new Error(`The trade site says too many searches – wait ${wait || 'a minute'} seconds and try again.`);
      err.rateLimited = true; throw err;
    }
    if (!res.ok || !json.id) { const e = new Error((json.error && json.error.message) || `HTTP ${res.status}`); e.status = res.status; throw e; }
    json._near = nearRateLimit(res.headers);
    return json;
  }

  // Same search, but sent from inside a (hidden) page on pathofexile.com, like the
  // trade site itself does. Only used when you've signed in to pathofexile.com in the app.
  let tradeWin = null;
  // The one hidden, signed-in trade page that searches, listing fetches, the sign-in check and hideout
  // trips all run their requests from. Everyone waits for the same first load: a second loadURL while
  // the first is still loading would cancel it, and a request run on the half-loaded page would go out
  // from the blank page before it (without your sign-in). Once it's on the trade site it stays there.
  let tradeLoading = null;
  function tradePage(url) {
    if (!tradeWin || tradeWin.isDestroyed()) {
      tradeWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, partition: POE_PARTITION } });
      tradeLoading = null;
    }
    const win = tradeWin;
    if (tradeLoading) return tradeLoading;
    if (!win.isDestroyed() && win.webContents.getURL().startsWith(trade.BASE)) return Promise.resolve(win.webContents);
    const p = Promise.race([win.loadURL(url), new Promise((_, rej) => setTimeout(() => rej(new Error('page load timed out')), 15000))])
      .then(() => win.webContents);
    tradeLoading = p;
    const clear = () => { if (tradeLoading === p) tradeLoading = null; };
    p.then(clear, clear);
    return p;
  }
  async function postSearchViaPage(league, body, game) {
    const wc = await tradePage(trade.pageUrl(game, league));
    const js = `fetch(${JSON.stringify(trade.searchUrl(league, game))}, { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: ${JSON.stringify(JSON.stringify(tradeBody(body)))} })
    .then(async (r) => ({ status: r.status, json: await r.json().catch(() => ({})),
      h: Object.fromEntries(['x-rate-limit-ip', 'x-rate-limit-ip-state', 'x-rate-limit-account', 'x-rate-limit-account-state', 'retry-after'].map((k) => [k, r.headers.get(k)])) }))`;
    const r = await Promise.race([
      wc.executeJavaScript(js, true),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 15000)),
    ]);
    if (r && r.h) learnLimits((k) => r.h[k]);
    if (r && r.status === 429) {
      const wait = r.h && r.h['retry-after'];
      const err = new Error(`The trade site says too many searches – wait ${wait || 'a minute'} seconds and try again.`);
      err.rateLimited = true; throw err;
    }
    if (r && r.json && r.json.id && r.h) r.json._near = nearRateLimit({ get: (k) => r.h[k] });
    if (!r || r.status !== 200 || !r.json || !r.json.id) {
      const e = new Error((r && r.json && r.json.error && r.json.error.message) || `HTTP ${r && r.status}`); e.status = r && r.status; throw e;
    }
    return r.json;
  }

  // Runs a search and returns { ok, total, url }. Doesn't open the browser:
  // callers decide (so a search with 0 results can be loosened first).
  const statusBroken = {}; // per game: set if that trade site rejects 'available'
  // o.game: which game's trade site (default: the game you're playing; a saved search keeps its own)
  // when a search last went out (the follow-ups wait until you've stopped searching for a while)
  let lastSearchAt = 0;
  const searchIdleMs = () => Date.now() - lastSearchAt;
  // the last time the trade site refused a weighted search because you're signed out (0 = not seen)
  let weightRefusedAt = 0;
  const WEIGHT_SIGN_IN = 'The trade site only takes searches weighted for your build when you\'re signed in to pathofexile.com (Settings → Trade site account).';
  // the signed-out limit searches are fitted to (lowered for an hour when the site refuses less)
  const ANON_FLOOR = 6;
  let anonLimitDrop = null;
  const anonLimit = () => (anonLimitDrop && Date.now() - anonLimitDrop.at < 3600 * 1000 ? anonLimitDrop.limit : trade.SIGNED_OUT_LIMIT);
  async function runSearch(league, body, label, o = {}) {
    const game = o.game || C.tg();
    if (!o.background) lastSearchAt = Date.now();
    // a search for the game you just left (alerts excepted: they run for both games)
    if (!o.anyGame && game !== C.store.activeGame()) { C.log(`search ${label || ''}: stopped, you changed game`); return C.SWITCHED(); }
    trade.adaptQuery(body, game);
    if (statusBroken[game] && body.query.status && body.query.status.option === 'available') body.query.status.option = 'online';
    const weighted = (body.query.stats || []).some((g) => /^weight/.test(g.type || '') && (g.filters || []).some((f) => !f.disabled));
    // Signed out, the trade site refuses a search by what the WHOLE search costs, item filters
    // included (trade/complexity.js): a price check on a weapon has room for only a few stats. Cut it
    // to fit before it goes out, so no search is spent on a refusal. Not for a caller with its own
    // smaller sizes (o.shrinkable), a weighted search (refused signed out anyway) or a background check.
    let fitted = false;
    if (!o.background && !o.shrinkable && !weighted && !(await C.signedIn())) {
      const lim = anonLimit();
      const before = trade.queryCost(body);
      const fit = trade.fitQuery(body, lim, body.mustHaveIds);
      if (fit.trimmed) {
        C.log(`search ${label || ''}: ${before} filters is over the trade site's signed-out limit (${lim}), sending ${trade.queryCost(fit.body)} (${trade.statFilterCount(body)} stats → ${trade.statFilterCount(fit.body)})`);
        body = fit.body; fitted = true;
      }
    }
    C.log(`search ${label || ''} ${C.G(game).short} league=${league} body=${JSON.stringify(tradeBody(body))}`);
    const errors = []; const fails = []; let complex = 0;
    // signed in, the trade site allows bigger searches: send it from your signed-in page first. Not signed
    // in, only the app's own request: when the trade site refuses it, that's its answer (we don't retry the
    // same request through a hidden page to get around it)
    const order = (await C.signedIn()) ? [['page', postSearchViaPage], ['app', postSearch]] : [['app', postSearch]];
    for (const [name, fn] of order) {
      if (!(await searchSlot(o.maxWait == null ? 30000 : o.maxWait))) {
        const w = Math.ceil(searchWait() / 1000);
        return { ok: false, league, rateLimited: true, error: `The trade site allows only a few searches a minute – try again in ${w} seconds.` };
      }
      try {
        const json = await fn(league, body, game);
        C.log(`search via ${name}: id=${json.id} total=${json.total}`);
        if (!o.background && C.usage) C.usage.count('searches');
        return {
          ok: true, league, game, total: json.total, url: trade.resultsUrl(league, json.id, game), near: !!json._near,
          searchId: json.id, ids: Array.isArray(json.result) ? json.result.slice(0, 100) : [], body, ...(fitted ? { shrunk: true } : {}),
        };
      } catch (err) {
        const msg = err.message || String(err);
        C.log(`search via ${name} failed: ${msg}`);
        if (err.rateLimited) return { ok: false, league, error: msg, rateLimited: true };
        if (/status/i.test(msg) && body.query.status && body.query.status.option !== 'online') {
          statusBroken[game] = true;
          C.log('trade site rejected the listing status; retrying with "online"');
          return runSearch(league, { ...body, query: { ...body.query, status: { option: 'online' } } }, label, o);
        }
        errors.push(`${name}: ${msg}`); fails.push({ status: err.status, msg });
        // the other route would get the same answer and cost another search
        if (/too complex/i.test(msg)) { complex++; break; }
        if (/rate limit/i.test(msg)) { searchBlockedUntil = Math.max(searchBlockedUntil, Date.now() + 60000); return { ok: false, league, error: msg, rateLimited: true }; }
      }
    }
    // "too complex" and the caller has no smaller form of its own (o.shrinkable): drop the filters that
    // matter least and try again, a few times at most (each try is a search under the rate limit).
    // Not for background checks (an alert on a different search would be a different alert).
    const tries = o.shrunk || 0;
    // Signed out, the trade site (since PoE2 1.0) refuses every weighted search, even one with a
    // single stat, with "too complex... Logging in will increase this limit" (checked 2026-12-26).
    // Dropping filters can't help then, and each try costs a search: tell the caller at once, so it
    // can switch to a search without a weight group.
    if (complex && weighted && !(await C.signedIn())) {
      weightRefusedAt = Date.now();
      C.log(`search ${label || ''}: signed out, the trade site refuses weighted searches`);
      if (!o.background && C.usage && !o.shrinkable) {
        C.usage.problem('trade', 'complex');
        if (C.usage.complex) C.usage.complex(trade.searchArea(label));
      }
      return { ok: false, league, tooComplex: true, weightRefused: true, error: WEIGHT_SIGN_IN };
    }
    // refused although it fitted the signed-out limit: the site's limit has dropped (it does when the
    // site is busy). Fit the next searches to less, for an hour
    if (complex && !o.background && !(await C.signedIn())) {
      const cost = trade.queryCost(body);
      if (cost <= anonLimit()) { anonLimitDrop = { limit: Math.max(ANON_FLOOR, cost - 1), at: Date.now() }; C.log(`search ${label || ''}: refused at ${cost}, fitting searches to ${anonLimitDrop.limit} for an hour`); }
    }
    // stats first (by half: the site's answer says it's well over), then the least important item filters
    const smaller = complex && !o.shrinkable && !o.background && tries < 4 ? (trade.shrinkQuery(body, body && body.mustHaveIds) || trade.dropItemFilter(body)) : null;
    if (smaller) {
      C.log(`search ${label || ''}: too many filters (${trade.statFilterCount(body)} stat filters), trying ${trade.statFilterCount(smaller)}`);
      const r = await runSearch(league, smaller, label, { ...o, shrunk: tries + 1 });
      if (r && r.ok && !tries && C.usage && C.usage.complex) C.usage.complex('fixed');
      return r && r.ok ? { ...r, shrunk: true } : r;
    }
    // a "too complex" answer the caller will retry with fewer filters (o.shrinkable) isn't a failure:
    // the smaller search usually works. Counted only when nothing smaller is left to try.
    if (!o.background && C.usage && !(complex && o.shrinkable)) {
      C.usage.problem('trade', trade.failReason(fails));
      if (complex && C.usage.complex) C.usage.complex(trade.searchArea(label));
    }
    // the browser link would fail the same way: let the caller make the search smaller
    if (complex) return { ok: false, league, tooComplex: true, error: 'The trade site says this search has too many filters.' };
    // Last resort: a pre-filled search link (we can't know how many results).
    return { ok: true, league, game, total: null, url: trade.prefilledUrl(league, body, game), fallback: errors.join('; ') };
  }

  // Show the results: in the app's results window (default) or the browser.
  // ctx: { item, mode, title } - the item searched for (its class is needed to
  // read the listings, and listings are scored against your equipped gear).
  async function deliver(r, ctx) {
    if (!r.url || (r.total != null && r.total <= 0)) return r;
    if (r.game && r.game !== C.store.activeGame()) return C.SWITCHED(); // finished after you changed game
    // the trade site didn't answer: offer the pre-filled link, never open a browser over the game by itself
    if (r.fallback) return r;
    try { C.savedFeature.record(r, ctx); } catch (err) { C.log('history: ' + err.message); }
    const inApp = r.searchId && r.ids && r.ids.length;
    if (inApp) {
      const shown = await C.showResults(r, ctx || {});
      if (shown === true) { r.inApp = true; r.opened = true; return r; }
      if (shown === 'superseded') return r; // a newer search (or the other game) took its place
    }
    await shell.openExternal(r.url); r.opened = true;
    return r;
  }
  async function openIfAny(r, ctx) { return deliver(r, ctx); }
  function searchKey(body) {
    return require('crypto').createHash('sha1').update(JSON.stringify(body.query)).digest('hex').slice(0, 16);
  }

  return {
    searchIdleMs,
    UA,
    POE_PARTITION,
    getJson,
    tradeDataBy,
    loadTradeData,
    leagueOk,
    pickLeague,
    nearRateLimit,
    searchLog,
    searchWait,
    get tradeWin() { return tradeWin; }, set tradeWin(v) { tradeWin = v; },
    tradePage,
    runSearch,
    get weightRefusedAt() { return weightRefusedAt; },
    WEIGHT_SIGN_IN,
    openIfAny,
    searchKey,
  };
};
