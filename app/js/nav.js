// Remote-control navigation: arrow keys move to the nearest focusable (.f) element in that direction.
var KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
  BACK: 10009, ESC: 27, BACKSPACE: 8,
  PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412,
  IME_DONE: 65376, IME_CANCEL: 65385
};

var nav = (function () {
  var cur = null;
  var lastMain = null; // where Right returns to from the side bar
  var scope = document.body; // where focusable elements are looked for (the page, or an open menu)

  function visible(el) {
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function inRail(el) { return !!el.closest('#rail'); }

  // Scroll the row sideways and the page up or down, just enough. A whole section (title + row) is kept in view.
  function reveal(el) {
    var rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    var row = el.closest('.row');
    if (row) {
      var a = row.getBoundingClientRect(), e = el.getBoundingClientRect(), peek = 5 * rem;
      if (e.left < a.left + peek) row.scrollLeft -= a.left + peek - e.left;
      else if (e.right > a.right - peek) row.scrollLeft += e.right - a.right + peek;
    }
    var box = el.closest('#menu') || el.closest('#view');
    if (!box) return;
    var b = box.getBoundingClientRect(), top = 5 * rem, bottom = 2 * rem;
    var r = (el.closest('section') || el).getBoundingClientRect();
    if (r.height > b.height - top - bottom) r = el.getBoundingClientRect();
    if (r.top < b.top + top) box.scrollTop -= b.top + top - r.top;
    else if (r.bottom > b.bottom - bottom) box.scrollTop += r.bottom - b.bottom + bottom;
  }

  function set(el) {
    if (!el) return;
    if (cur) cur.classList.remove('sel');
    cur = el;
    el.classList.add('sel');
    if (scope === document.body && !inRail(el)) lastMain = el;
    reveal(el);
  }

  function first() {
    var all = scope.querySelectorAll('.f');
    for (var i = 0; i < all.length; i++) if (visible(all[i])) return set(all[i]);
  }

  function move(dir) {
    if (!cur || !scope.contains(cur)) return first();
    var rail = inRail(cur);
    if (rail && dir === KEY.RIGHT) {
      return set(lastMain && document.contains(lastMain) ? lastMain : document.querySelector('#view .f'));
    }
    var a = cur.getBoundingClientRect(), ax = a.left + a.width / 2;
    var across = dir === KEY.LEFT || dir === KEY.RIGHT;
    var found = [], nearest = Infinity;
    scope.querySelectorAll('.f').forEach(function (el) {
      if (el === cur || inRail(el) !== rail || !visible(el)) return;
      var b = el.getBoundingClientRect(), gap;
      if (across && (b.bottom <= a.top || b.top >= a.bottom)) return; // left/right never leave the row
      if (dir === KEY.LEFT) gap = a.left - b.right;
      else if (dir === KEY.RIGHT) gap = b.left - a.right;
      else if (dir === KEY.UP) gap = a.top - b.bottom;
      else gap = b.top - a.bottom;
      if (gap < -1) return;
      nearest = Math.min(nearest, gap);
      found.push({ el: el, gap: gap, side: across ? 0 : Math.abs(b.left + b.width / 2 - ax) });
    });
    // The closest row wins, then the best aligned element in it. A short row is never skipped.
    found = found.filter(function (f) { return f.gap <= nearest + 24; });
    found.sort(function (x, y) { return x.side - y.side || x.gap - y.gap; });
    if (found.length) set(found[0].el);
    else if (dir === KEY.LEFT && !rail) {
      var home = document.querySelector('#rail .on');
      if (home && scope.contains(home) && visible(home)) set(home);
    }
  }

  var handler = null; // set by the player; returns true when it used the key

  var downKey = null, downAt = 0; // a key that repeats without being let go is held
  document.addEventListener('keyup', function () { downKey = null; });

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
    var now = Date.now(), held = k === downKey && now - downAt < 1000;
    downKey = k; downAt = now;
    if (held && (k === KEY.ENTER || k === KEY.BACK || k === KEY.PLAYPAUSE)) return; // one press, one action
    if (handler && handler(k, held)) return;
    if (cur && cur.dataset.set && scope.contains(cur) && (k === KEY.LEFT || k === KEY.RIGHT || k === KEY.ENTER)) {
      return subStyle.adjust(cur, k === KEY.LEFT ? -1 : k === KEY.RIGHT ? 1 : 0);
    }
    if (k >= 37 && k <= 40) move(k);
    else if (k === KEY.ENTER && cur) {
      if (cur.tagName === 'INPUT') cur.focus();
      else cur.click();
    } else if (k === KEY.BACK) app.back();
  });

  return {
    set: set,
    first: first,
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
