'use strict';

// Levelling (PoE2): the elemental resistance penalty a character in the campaign really has.
//
// Path of Building 2 calculates with the endgame's -60% unless the build sets another penalty, so a
// character in Act 3 (-20%) looked 40% short on every element: LOSES RESISTANCE, "caps your …" and
// resistance-first searches were all judged against a cap it doesn't have yet. Ported from darksoon's
// fork (core/leveling.js); the act from the area id is from LagExpress's fork.

const PENALTIES = [0, -10, -20, -30, -40, -50, -60]; // the values PoB 2 offers for resistancePenalty

// act of a campaign area id from Client.txt ("G3_10", "g3_town" -> 3); null for anything else
function actOfArea(area) {
  const m = String(area || '').trim().match(/^G(\d+)_/i);
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 6 ? n : null;
}

// the penalty in an area: its act for a campaign area, else by the area's level (a map or anything at
// 65+ is the endgame); null when it can't tell (a hideout, a league zone…)
function penaltyOfArea(area, areaLevel) {
  const act = actOfArea(area);
  if (act) return (1 - act) * 10;
  const lv = Number(areaLevel) || 0;
  if (/^Map/i.test(String(area || '')) || lv >= 65) return -60;
  return null;
}

const PEN_RE = /<Input\b[^>]*\bname="resistancePenalty"[^>]*\/>/;
// the build sets its own penalty (in any config set): it's left alone
const hasResPenalty = (xml) => typeof xml === 'string' && PEN_RE.test(xml);

// Set PoB's resistancePenalty in the build's active config set (added when it isn't there).
function withResPenalty(xml, pen) {
  if (typeof xml !== 'string' || !PENALTIES.includes(pen)) return xml;
  const input = `<Input name="resistancePenalty" number="${pen}"/>`;
  const setIn = (body) => (PEN_RE.test(body) ? body.replace(PEN_RE, input) : input + body);
  const cfg = xml.match(/<Config\b([^>]*)>([\s\S]*?)<\/Config>/);
  if (cfg) {
    const active = (cfg[1].match(/\bactiveConfigSet="([^"]*)"/) || [])[1];
    let done = false;
    let inner = cfg[2].replace(/(<ConfigSet\b([^>]*)>)([\s\S]*?)(<\/ConfigSet>)/g, (all, open, attrs, body, close) => {
      const id = (attrs.match(/\bid="([^"]*)"/) || [])[1];
      if (done || (active != null && id !== active)) return all;
      done = true;
      return open + setIn(body) + close;
    });
    if (!done) {
      if (/<ConfigSet\b[^>]*\/>/.test(inner)) inner = inner.replace(/<ConfigSet\b([^>]*)\/>/, `<ConfigSet$1>${input}</ConfigSet>`);
      else inner = setIn(inner); // an old build: the inputs sit right in <Config>
    }
    return xml.replace(cfg[0], () => `<Config${cfg[1]}>${inner}</Config>`);
  }
  if (/<Config\b[^>]*\/>/.test(xml)) return xml.replace(/<Config\b([^>]*)\/>/, (_m, a) => `<Config${a}>${input}</Config>`);
  return xml.replace(/(<\/PathOfBuilding2?>\s*)$/, (m) => `<Config>${input}</Config>${m}`);
}

module.exports = { PENALTIES, actOfArea, penaltyOfArea, hasResPenalty, withResPenalty };
