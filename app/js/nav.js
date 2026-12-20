// Remote-control navigation: arrow keys move to the nearest focusable (.f) element in that direction.
var KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
  BACK: 10009, ESC: 27, BACKSPACE: 8,
  PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412,
  IME_DONE: 65376, IME_CANCEL: 65385
};

var nav = (function () {
  var cur = null;
  var scope = document.body; // where focusable elements are looked for (the view, or an open menu)

  function visible(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function set(el) {
    if (!el) return;
    if (cur) cur.classList.remove('sel');
    cur = el;
    el.classList.add('sel');
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function first() {
    var all = scope.querySelectorAll('.f');
    for (var i = 0; i < all.length; i++) if (visible(all[i])) return set(all[i]);
  }

  function move(dir) {
    if (!cur || !scope.contains(cur)) return first();
    var a = cur.getBoundingClientRect();
    var ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    var best = null, bestScore = Infinity;
    var all = scope.querySelectorAll('.f');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el === cur || !visible(el)) continue;
      var b = el.getBoundingClientRect();
      var bx = b.left + b.width / 2, by = b.top + b.height / 2;
      var dx = bx - ax, dy = by - ay;
      var main, side;
      var sameRow = b.bottom > a.top && b.top < a.bottom; // left/right never leave the row
      if (dir === KEY.LEFT) { main = -dx; side = dy; if (b.right > a.left + 1 || !sameRow) continue; }
      else if (dir === KEY.RIGHT) { main = dx; side = dy; if (b.left < a.right - 1 || !sameRow) continue; }
      else if (dir === KEY.UP) { main = -dy; side = dx; if (b.bottom > a.top + 1) continue; }
      else { main = dy; side = dx; if (b.top < a.bottom - 1) continue; }
      // Rows first: being off-axis costs much more than being far.
      var score = main + Math.abs(side) * 3;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (best) set(best);
  }

  var handler = null; // set by the screen or the player; returns true when it used the key

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    var inInput = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (inInput) {
      if (k === KEY.IME_DONE || k === KEY.IME_CANCEL || k === KEY.UP || k === KEY.DOWN || k === KEY.ESC || k === KEY.ENTER) {
        document.activeElement.blur();
        if (k === KEY.UP || k === KEY.DOWN) move(k);
        e.preventDefault();
      }
      return;
    }
    if (k === KEY.ESC || k === KEY.BACKSPACE) k = KEY.BACK; // desktop browser testing
    e.preventDefault();
    if (handler && handler(k)) return;
    if (k >= 37 && k <= 40) move(k);
    else if (k === KEY.ENTER && cur) {
      if (cur.tagName === 'INPUT') cur.focus();
      else cur.click();
    } else if (k === KEY.BACK) app.back();
  });

  return {
    set: set,
    first: first,
    move: move,
    get cur() { return cur; },
    setScope: function (el) { scope = el || document.body; },
    setHandler: function (h) { handler = h; }
  };
})();

// Let the TV send media keys to the app, not only arrows / OK / Back.
try {
  ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind'].forEach(function (k) {
    tizen.tvinputdevice.registerKey(k);
  });
} catch (e) { /* not on a TV */ }
