'use strict';

// What the updater's events mean for the app's "update" state. Kept apart from features/updates.js so
// it can be tested without electron-updater.
//
// The updater looks for updates again every 6 hours, also while a downloaded one waits for a restart.
// Those checks must not take the waiting update away: "Restart to update" and the restart while the
// game is closed both need the state to stay "ready".
//   upd: { state, version, error, checked, readyVersion, told }; changes upd and returns
//   { notify } (say once per version that it's ready)
function apply(upd, event, info = {}, now = Date.now()) {
  const waiting = !!upd.readyVersion;
  switch (event) {
    case 'checking':
      if (!waiting) { upd.state = 'checking'; upd.error = null; }
      break;
    case 'none':
      upd.checked = now;
      if (!waiting) upd.state = 'latest';
      break;
    case 'available':
      upd.checked = now;
      // the one that's already here
      if (waiting && upd.readyVersion === info.version) break;
      // a newer one: with automatic downloads the updater drops the old file as it starts on this one;
      // without them the one that's here can still be installed
      if (waiting && !info.autoDownload) break;
      upd.readyVersion = null; upd.progress = null; upd.error = null;
      upd.state = info.autoDownload ? 'downloading' : 'available';
      upd.version = info.version;
      break;
    case 'downloaded': {
      upd.state = 'ready'; upd.version = info.version; upd.readyVersion = info.version; upd.error = null;
      const notify = upd.told !== info.version;
      upd.told = info.version;
      return { notify };
    }
    case 'error':
      if (!waiting) { upd.state = 'error'; upd.error = String(info.message || info).split('\n')[0]; }
      break;
    default:
  }
  return { notify: false };
}

module.exports = { apply };
