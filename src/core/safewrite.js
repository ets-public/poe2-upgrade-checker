'use strict';

// Replaces a file in one go: the new text is on the disk in full before it takes the old file's
// place, so a crash or power cut leaves the old file or the new one, never half of one.
const fs = require('fs');

const wait = (ms) => { const until = Date.now() + ms; while (Date.now() < until) { /* short wait before retrying */ } };

function safeWrite(file, text) {
  let target = file;
  try { target = fs.realpathSync(file); } catch (_) { /* a new file */ } // a link stays a link: what it points to is replaced
  const tmp = target + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    // Windows: the game, the indexer or antivirus can hold the file for a moment
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, target); return; } catch (err) { if (i >= 4) throw err; wait(50 * (i + 1)); }
    }
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch (_) { /* never made */ }
    throw err;
  }
}

module.exports = { safeWrite };
