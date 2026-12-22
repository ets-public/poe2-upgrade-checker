'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { x11Args, FLAG, MARK } = require('../src/core/waylandfix');

const way = { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0' };
test('Wayland desktops: the app starts again once with X11 on its command line (issue #52)', () => {
  assert.deepStrictEqual(x11Args('linux', ['/app', '--hidden'], way), ['--hidden', FLAG]);
  assert.strictEqual(x11Args('linux', ['/app', '--hidden', FLAG], way), null, 'the second start carries on');
  assert.strictEqual(x11Args('linux', ['/app', '--ozone-platform=wayland'], way), null, 'the player\'s own choice stays');
  const now = Date.now();
  assert.strictEqual(x11Args('linux', ['/app'], { ...way, [MARK]: String(now - 1000) }, now), null, 'never a loop, even if the switch gets lost');
  assert.deepStrictEqual(x11Args('linux', ['/app'], { ...way, [MARK]: String(now - 3600e3) }, now), [FLAG], 'an update\'s restart hours later gets it again');
});
test('Windows, plain X11 and Wayland without XWayland start as usual', () => {
  assert.strictEqual(x11Args('win32', ['app.exe'], way), null);
  assert.strictEqual(x11Args('linux', ['/app'], { DISPLAY: ':0' }), null);
  assert.strictEqual(x11Args('linux', ['/app'], { WAYLAND_DISPLAY: 'wayland-0' }), null);
});
