'use strict';

// What to say, and which button to offer, when Path of Building can't judge an item. The raw
// error ("Unknown ascendancy "Shadow2"", "failed to start: …") means little to a player; this
// turns it into one plain sentence and the fix that most likely works.
//   msg: the error the popup would show
//   upd: the updater's state ({ state, version, newer }) or null
// -> { kind, text, actions: [{ id, label }] } or null for an item Path of Building just couldn't read

const NEWER = /unknown (ascendancy|class|skill|gem|node)|ascendancy .*not found|(tree|tree version).*(not found|unknown|unsupported)|unsupported (tree|version)|newer version/i;
const START = /failed to start|not responding|no answer from path of building|engine (stopped|crashed)/i;
const LOAD = /could(n't| not) load (the|your) build|error loading build|invalid build|bad build/i;

// the update the app can offer right now, as a button: restart into a downloaded one, download one,
// or (portable / other builds that can't update themselves) open the releases page
function updateAction(upd) {
  if (!upd) return null;
  if (upd.state === 'ready' && upd.version) return { id: 'restart', label: `Restart to update to ${upd.version}` };
  if (upd.state === 'available' && upd.version) return { id: 'download', label: `Download ${upd.version}` };
  if (upd.newer && upd.newer.version) return { id: 'release', label: `Get ${upd.newer.version}` };
  return null;
}

function explain(msg, upd) {
  const m = String(msg || '');
  if (!m) return null;
  const up = updateAction(upd);
  const withUpdate = (list) => (up ? [up, ...list] : list);
  if (NEWER.test(m)) {
    return {
      kind: 'newer',
      text: up
        ? "Your build uses something this version's Path of Building doesn't know yet (from a newer game patch). The update knows it."
        : "Your build uses something this version's Path of Building doesn't know yet (from a newer game patch). An app update will add it; until then items are judged by gear score.",
      actions: withUpdate([{ id: 'reimport', label: 'Import build again' }]),
    };
  }
  if (START.test(m)) {
    return {
      kind: 'start',
      text: 'Path of Building didn\'t start, so items are judged by gear score for now. Antivirus sometimes blocks it; the log says why.',
      actions: withUpdate([{ id: 'retry', label: 'Try again' }, { id: 'log', label: 'Open log' }]),
    };
  }
  if (LOAD.test(m)) {
    return {
      kind: 'load',
      text: 'Path of Building couldn\'t load your build, so items are judged by gear score for now. Importing it again usually fixes this.',
      actions: withUpdate([{ id: 'reimport', label: 'Import build again' }, { id: 'retry', label: 'Try again' }]),
    };
  }
  return null; // this one item: nothing to fix in the app
}

module.exports = { explain, updateAction };
