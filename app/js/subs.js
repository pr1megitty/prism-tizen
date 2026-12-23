// How subtitles look on this TV. Same options as the official app, stored on the TV only.
// The values become CSS variables, so the player and the Settings preview share one style.
var subStyle = (function () {
  var DEFAULTS = { size: 100, color: 'white', outline: 'normal', shadow: true, background: false, lift: 3 };
  var COLORS = { white: '#fff', yellow: '#FFE15A', gray: '#D2D2D2' };
  function range(a, b, step) { var o = []; for (var i = a; i <= b; i += step) o.push(i); return o; }
  function cap(v) { return v.charAt(0).toUpperCase() + v.slice(1); }
  function onOff(v) { return v ? 'On' : 'Off'; }
  function pct(v) { return v + '%'; }
  var FIELDS = {
    size: ['Size', range(60, 200, 10), pct],
    color: ['Colour', ['white', 'yellow', 'gray'], cap],
    outline: ['Outline', ['off', 'thin', 'normal'], cap],
    shadow: ['Shadow', [false, true], onOff],
    background: ['Dark background', [false, true], onOff],
    lift: ['Height', range(0, 45, 3), function (v) { return v ? pct(v) : 'Bottom'; }]
  };

  var s = Object.assign({}, DEFAULTS);
  try {
    var saved = JSON.parse(localStorage.getItem('subStyle')) || {};
    for (var k in FIELDS) if (FIELDS[k][1].indexOf(saved[k]) >= 0) s[k] = saved[k];
  } catch (e) { /* unreadable: keep the defaults */ }

  function apply() {
    var shadows = [], r = { off: 0, thin: 0.021, normal: 0.0375 }[s.outline];
    if (r) [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].forEach(function (o) {
      shadows.push(o[0] * r + 'em ' + o[1] * r + 'em 0 #000');
    });
    if (s.shadow) shadows.push('0 0.04em 0.12em rgba(0,0,0,0.87)');
    var css = document.documentElement.style;
    css.setProperty('--sub-size', 2.4 * s.size / 100 + 'rem');
    css.setProperty('--sub-color', COLORS[s.color]);
    css.setProperty('--sub-shadow', shadows.join(',') || 'none');
    css.setProperty('--sub-bg', s.background ? 'rgba(0,0,0,0.7)' : 'transparent');
    css.setProperty('--sub-lift', s.lift + '%');
    css.setProperty('--sub-lift-osd', Math.max(26, s.lift) + '%'); // stays above the seek bar
  }

  function rows() {
    return Object.keys(FIELDS).map(function (k) {
      return '<div class="f set" data-k="set-' + k + '" data-set="' + k + '"><span>' + FIELDS[k][0] + '</span>' +
        '<span class="val"><i>‹</i><b>' + FIELDS[k][2](s[k]) + '</b><i>›</i></span></div>';
    }).join('') + '<div class="f set" data-k="set-reset" data-set="reset"><span>Reset to standard</span></div>';
  }

  // dir -1 / 1 = left / right on the remote; 0 = OK, which goes to the next value and wraps around.
  function adjust(el, dir) {
    var k = el.dataset.set;
    if (k === 'reset') { if (dir) return; s = Object.assign({}, DEFAULTS); }
    else {
      var vals = FIELDS[k][1], i = vals.indexOf(s[k]);
      s[k] = vals[dir ? Math.max(0, Math.min(vals.length - 1, i + dir)) : (i + 1) % vals.length];
    }
    localStorage.setItem('subStyle', JSON.stringify(s));
    apply();
    el.parentNode.querySelectorAll('[data-set] b').forEach(function (b) {
      var key = b.closest('[data-set]').dataset.set;
      b.textContent = FIELDS[key][2](s[key]);
    });
  }

  apply();
  return { rows: rows, adjust: adjust };
})();
