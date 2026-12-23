// Screens. Each screen is an async function that returns HTML. Look: DESIGN.md of the main PR1ME app,
// without blur, shadows or animation, which are slow on low-end TVs.
var app = (function () {
  var view = document.getElementById('view');
  var rail = document.getElementById('rail');
  var stack = []; // [{screen, arg, focusKey}]
  var stash = {}; // data of the open page

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  var ICONS = {
    home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
    search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
    history: 'M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.95 8.95 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z',
    settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
    check: 'M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
    heart: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
    play: 'M8 5v14l11-7z',
    star: 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
    person: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'
  };
  function icon(n) { return '<svg class="ic" viewBox="0 0 24 24"><path d="' + ICONS[n] + '"/></svg>'; }

  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.add('hidden'); }, 4000);
  }

  // Leaving needs two presses: the first shows msg, the second, while it is still on screen, returns true.
  function again(msg) {
    var t = document.getElementById('toast');
    if (!t.classList.contains('hidden') && t.textContent === msg) { t.classList.add('hidden'); return true; }
    toast(msg);
    return false;
  }

  // Load pictures only when they scroll into view: the TV has little memory.
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.isIntersecting) { e.target.src = e.target.dataset.src; io.unobserve(e.target); }
    });
  }, { rootMargin: '400px' });
  function lazy() { view.querySelectorAll('img[data-src]').forEach(function (i) { if (!i.src) io.observe(i); }); }
  function img(id, type, h) { return '<img onerror="this.style.visibility=\'hidden\'" data-src="' + api.image(id, type, h) + '">'; }

  // ---- text helpers
  function epNo(it) { return 'S' + (it.ParentIndexNumber == null ? '?' : it.ParentIndexNumber) + ' E' + (it.IndexNumber == null ? '?' : it.IndexNumber); }
  function time(d) { return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function runtime(t) {
    var m = Math.max(1, Math.round(t / 6e8)), h = Math.floor(m / 60);
    return h ? h + 'h ' + m % 60 + 'm' : m + 'm';
  }
  function position(it) { return (it.UserData && it.UserData.PlaybackPositionTicks) || 0; }

  // ---- building blocks
  function pic(it, id, type, h) {
    var ud = it.UserData || {};
    var pct = it.RunTimeTicks && position(it) ? position(it) / it.RunTimeTicks * 100 : 0;
    return '<div class="pic">' + img(id, type, h) +
      (pct ? '<div class="prog"><div style="width:' + pct + '%"></div></div>' : '') +
      (ud.Played ? '<div class="tick">' + icon('check') + '</div>' : '') + '</div>';
  }

  function card(it, wide, meta) {
    var id = it.Id, type = 'Primary', ep = it.Type === 'Episode';
    if (wide && ep && !(it.ImageTags && it.ImageTags.Primary)) { id = it.SeriesId; type = 'Backdrop'; }
    else if (wide && !ep && it.BackdropImageTags && it.BackdropImageTags.length) type = 'Backdrop';
    return '<div class="f card' + (wide ? ' wide' : '') + '" data-k="' + it.Id + '" data-id="' + it.Id + '" data-type="' + it.Type + '">' +
      pic(it, id, type, wide ? 240 : 330) +
      '<div class="name">' + esc(ep && it.SeriesName ? it.SeriesName : it.Name) + '</div>' +
      '<div class="meta">' + (ep ? epNo(it) + ' · ' + esc(it.Name) : it.ProductionYear || '') + '</div>' +
      (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</div>';
  }

  function epCard(e) {
    return '<div class="f card epi" data-k="e' + e.Id + '" data-ep="' + e.Id + '" data-pos="' + position(e) + '">' + pic(e, e.Id, 'Primary', 260) +
      '<div class="name">' + (e.IndexNumber != null ? e.IndexNumber + '. ' : '') + esc(e.Name) + '</div>' +
      '<div class="meta">' + (e.RunTimeTicks ? runtime(e.RunTimeTicks) : '') + '</div>' +
      '<p>' + esc(e.Overview || '') + '</p></div>';
  }

  function section(title, inner) { return inner ? '<section><h2>' + esc(title) + '</h2><div class="row">' + inner + '</div></section>' : ''; }
  function row(title, list, wide) { return section(title, (list || []).map(function (it) { return card(it, wide); }).join('')); }
  function grid(list) { return list.map(function (it) { return card(it); }).join(''); }

  function cast(people) {
    return section('Cast', (people || []).filter(function (p) { return p.Type === 'Actor' || p.Type === 'GuestStar'; }).slice(0, 16).map(function (p) {
      return '<div class="f person" data-k="p' + p.Id + '" data-person="' + p.Id + '"><div class="face">' + (p.PrimaryImageTag ? img(p.Id, 'Primary', 200) : icon('person')) + '</div>' +
        '<div class="name">' + esc(p.Name) + '</div><div class="meta">' + esc(p.Role || '') + '</div></div>';
    }).join(''));
  }

  function btn(k, ic, label, attrs, cls) {
    return '<div class="f btn' + (cls ? ' ' + cls : '') + '" data-k="' + k + '" ' + (attrs || '') + '>' + (ic ? icon(ic) : '') + '<span>' + esc(label) + '</span></div>';
  }

  // Watched and favourite: the violet icon marks "on".
  function toggles(it) {
    var ud = it.UserData || {};
    return btn('watched', 'check', ud.Played ? 'Watched' : 'Mark watched', 'data-flag="Played"', ud.Played ? 'active' : '') +
      btn('fav', 'heart', ud.IsFavorite ? 'Favourite' : 'Add favourite', 'data-flag="IsFavorite"', ud.IsFavorite ? 'active' : '');
  }

  // What the file is, and whether this TV plays it untouched.
  function mediaInfo(src) {
    if (!src) return '';
    var st = src.MediaStreams || [];
    var v = st.filter(function (s) { return s.Type === 'Video'; })[0], a = player.pickAudio(src);
    var langs = [];
    st.forEach(function (s) {
      var n = s.Type === 'Subtitle' && (s.Language || s.DisplayTitle || 'Unknown');
      if (n && langs.indexOf(n) < 0) langs.push(n);
    });
    function line(l, t) { return t ? '<div><span>' + l + '</span>' + esc(t) + '</div>' : ''; }
    return '<div class="media">' +
      line('Video', v && [(v.Codec || '').toUpperCase(), v.Width && v.Width + '×' + v.Height, v.VideoRange !== 'SDR' && v.VideoRange, (src.Container || '').toUpperCase()].filter(Boolean).join(' · ')) +
      line('Audio', a && (a.DisplayTitle || a.Codec)) +
      line('Subtitles', langs.length ? langs.slice(0, 6).join(', ') + (langs.length > 6 ? ' +' + (langs.length - 6) : '') : 'None') +
      (player.badVideo(src) ? '<p class="convert">This TV cannot play ' + player.badVideo(src) + ' video. The server can convert it while you watch.</p>' : player.converts(a) ? '<p class="convert">Video plays directly. The server converts the audio.</p>' : '<p class="direct">Plays directly. No transcoding.</p>') + '</div>';
  }

  function hero(it, buttons) {
    var ep = it.Type === 'Episode', src = (it.MediaSources || [])[0];
    var own = it.BackdropImageTags && it.BackdropImageTags.length;
    var bd = own ? it.Id : it.ParentBackdropItemId;
    var v = src && (src.MediaStreams || []).filter(function (s) { return s.Type === 'Video'; })[0];
    var left = it.RunTimeTicks && it.Type !== 'Series' ? it.RunTimeTicks - position(it) : 0;
    var facts = [
      it.ProductionYear && esc(it.ProductionYear),
      it.OfficialRating && '<b class="rating">' + esc(it.OfficialRating) + '</b>',
      it.RunTimeTicks && runtime(it.RunTimeTicks),
      left > 0 && 'Ends at ' + time(new Date(Date.now() + left / 1e4)),
      it.CommunityRating && '<span class="star">' + icon('star') + it.CommunityRating.toFixed(1) + '</span>',
      v && v.Width && '<b class="chip">' + (v.Width > 2600 ? '4K' : v.Width > 1800 ? '1080p' : v.Width > 1200 ? '720p' : 'SD') + '</b>',
      v && v.VideoRange && v.VideoRange !== 'SDR' && '<b class="chip">' + esc(v.VideoRange) + '</b>'
    ].filter(Boolean).map(function (f) { return '<span>' + f + '</span>'; }).join('');
    return (bd ? '<div class="backdrop" style="background-image:url(\'' + api.image(bd, 'Backdrop', 720) + '\')"></div>' : '') +
      '<section class="hero' + (ep ? ' ep' : '') + '"><div class="poster">' + img(it.Id, 'Primary', 480) + '</div><div class="info">' +
      (ep ? '<div class="over">' + esc(it.SeriesName) + ' · Season ' + esc(it.ParentIndexNumber) + ' · Episode ' + esc(it.IndexNumber) + '</div>' : '') +
      '<h1>' + esc(it.Name) + '</h1>' +
      (it.Taglines && it.Taglines[0] ? '<div class="tagline">' + esc(it.Taglines[0]) + '</div>' : '') +
      '<div class="facts">' + facts + '</div>' +
      (it.Genres && it.Genres.length ? '<div class="genres">' + it.Genres.slice(0, 4).map(function (g) { return '<b class="chip">' + esc(g) + '</b>'; }).join('') + '</div>' : '') +
      '<p class="overview">' + esc(it.Overview || '') + '</p>' + mediaInfo(src) +
      '<div class="buttons">' + buttons + '</div></div></section>';
  }

  // Extra rows must not stop a page from opening.
  function quiet(p) { return p.catch(function () { return []; }); }

  // ---- history: cards grouped by day
  function dayName(iso) {
    if (!iso) return 'Earlier';
    var d = new Date(iso), now = new Date();
    var days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    var date = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
    return (days === 0 ? 'Today · ' : days === 1 ? 'Yesterday · ' : '') + date;
  }
  async function loadHistory() {
    var h = stash.history, page = await api.history(h.types, h.start, 40);
    h.start += page.length;
    var seen = page.filter(function (it) { var u = it.UserData || {}; return u.LastPlayedDate || u.Played; });
    h.items = h.items.concat(seen);
    h.done = page.length < 40 || seen.length < page.length;
    return seen;
  }
  function historyHtml() {
    var h = stash.history, day = null, html = '';
    h.items.forEach(function (it) {
      var u = it.UserData, name = dayName(u.LastPlayedDate);
      if (name !== day) { html += (day ? '</div></section>' : '') + '<section><h2>' + esc(name) + '</h2><div class="grid">'; day = name; }
      var left = it.RunTimeTicks - position(it);
      html += card(it, true, [u.LastPlayedDate && time(new Date(u.LastPlayedDate)), position(it) ? runtime(left) + ' left' : u.Played ? 'Watched' : ''].filter(Boolean).join(' · '));
    });
    return (day ? html + '</div></section>' : '<p class="dim">Nothing watched yet</p>') + (h.done ? '' : btn('older', '', 'Show older', 'data-older="1"'));
  }

  // ---- screens
  var screens = {
    login: async function () {
      return '<div class="login"><img src="logo.png" class="biglogo"><h1>PR1ME</h1>' +
        '<p class="dim">Sign in to your Jellyfin server</p>' +
        '<input class="f" id="srv" data-k="srv" placeholder="Server (e.g. 192.168.1.10:8096)" value="' + esc(api.server.replace(/^http:\/\//, '')) + '">' +
        '<input class="f" id="usr" data-k="usr" placeholder="Username">' +
        '<input class="f" id="pw" data-k="pw" type="password" placeholder="Password">' +
        '<div class="f btn" id="go" data-k="go">Sign in</div></div>';
    },

    home: async function () {
      var r = await Promise.all([api.resume(), quiet(api.nextUp()), api.views(), quiet(api.favorites())]);
      var views = r[2].filter(function (v) { return /movies|tvshows|homevideos|musicvideos|^$/.test(v.CollectionType || ''); });
      var latest = await Promise.all(views.map(function (v) { return quiet(api.latest(v.Id)); }));
      return '<header><img src="logo.png"><span>PR1ME</span><span id="clock">' + time(new Date()) + '</span></header>' +
        row('Continue watching', r[0], true) +
        row('Next up', r[1], true) +
        row('Libraries', views.map(function (v) { v.Type = 'Library'; return v; }), true) +
        views.map(function (v, i) { return row('Latest in ' + v.Name, latest[i]); }).join('') +
        row('Favourites', r[3]);
    },

    library: async function (arg) {
      var page = await api.browse(arg.id, 0);
      var more = page.total > page.items.length;
      return '<h1 class="title">' + esc(arg.name) + '<small>' + page.total + '</small></h1><div class="grid" id="grid" data-loaded="' + page.items.length + '">' +
        grid(page.items) + (more ? '<div class="f card more" data-k="more" id="more"><div class="pic">Show more</div></div>' : '') + '</div>';
    },

    person: async function (arg) {
      var list = await api.byPerson(arg.id);
      return '<h1 class="title">' + esc(arg.name) + '</h1><div class="grid">' + (grid(list) || '<p class="dim">Nothing found</p>') + '</div>';
    },

    detail: async function (arg) {
      var it = await api.item(arg.id), pos = position(it);
      if (it.Type === 'Series') {
        var s = await Promise.all([api.seasons(it.Id), quiet(api.nextUp(it.Id)), quiet(api.similar(it.Id))]);
        var next = s[1][0];
        var season = arg.season || (next && next.SeasonId) || (s[0][0] && s[0][0].Id);
        var eps = season ? await api.episodes(it.Id, season) : [];
        next = next || eps[0];
        stash = { item: it, next: next };
        return hero(it, (next ? btn('play', 'play', (position(next) ? 'Resume ' : 'Play ') + epNo(next), 'data-ep="' + next.Id + '" data-pos="' + position(next) + '"') : '') + toggles(it)) +
          '<section><h2>Episodes</h2><div class="row tabs">' + s[0].map(function (x) {
            return btn('s' + x.Id, '', x.Name, 'data-season="' + x.Id + '"', x.Id === season ? 'active' : '');
          }).join('') + '</div><div class="row" id="eps">' + eps.map(epCard).join('') + '</div></section>' +
          cast(it.People) + row('More like this', s[2]);
      }
      var ep = it.Type === 'Episode';
      var more = await quiet(ep && it.SeasonId ? api.episodes(it.SeriesId, it.SeasonId) : api.similar(it.Id));
      stash = { item: it };
      var bad = it.MediaSources && it.MediaSources[0] && player.badVideo(it.MediaSources[0]) ? ' data-server="1"' : '';
      return hero(it,
        btn('play', 'play', bad ? (pos ? 'Resume' : 'Play') + ' through the server' : pos ? 'Resume from ' + runtime(pos) : 'Play', 'data-play="' + pos + '"' + bad) +
        (pos ? btn('restart', '', 'Start over', 'data-play="0"' + bad) : '') + toggles(it) +
        (ep && it.SeriesId ? btn('series', '', 'All episodes', 'data-id="' + it.SeriesId + '" data-type="Series"') : '')) +
        (ep ? section('More from this season', more.map(epCard).join('')) : '') + cast(it.People) + (ep ? '' : row('More like this', more));
    },

    history: async function (arg) {
      stash = { history: { types: arg.types, start: 0, items: [] } };
      await loadHistory();
      return '<h1 class="title">Watch history</h1><div class="buttons">' +
        [['All', 'Movie,Episode'], ['Movies', 'Movie'], ['Episodes', 'Episode']].map(function (t) {
          return btn('h' + t[0], '', t[0], 'data-types="' + t[1] + '"', t[1] === arg.types ? 'active' : '');
        }).join('') + '</div><div id="days">' + historyHtml() + '</div>';
    },

    search: async function (arg) {
      var list = arg.q ? await api.search(arg.q) : [];
      return '<h1 class="title">Search</h1><input class="f" id="q" data-k="q" placeholder="Movies, shows and episodes" value="' + esc(arg.q || '') + '">' +
        '<div class="grid">' + (grid(list) || (arg.q ? '<p class="dim">Nothing found</p>' : '')) + '</div>';
    },

    settings: async function () {
      return '<h1 class="title">Settings</h1><div class="cols"><div><h2>Subtitles on this TV</h2><div class="panel">' + subStyle.rows() + '</div>' +
        '<p class="dim">◄ ► or OK changes a value. For text subtitles only.</p></div>' +
        '<div><h2>Preview</h2><div id="preview"><div class="subtext"><span>Do you hear that too?<br>Over there by the lake.</span></div></div>' +
        '<h2>Account</h2><p>' + esc(api.userName || 'Signed in') + '<br><span class="dim">' + esc(api.server) + '</span></p>' +
        btn('out', '', 'Sign out', 'data-go="logout"') + '<p class="dim">PR1ME for Samsung TV 0.3.0</p></div></div>';
    }
  };

  var RAIL = [['home', 'Home'], ['search', 'Search'], ['history', 'History'], ['settings', 'Settings']];
  rail.innerHTML = RAIL.map(function (r) {
    return '<div class="f" data-k="nav-' + r[0] + '" data-go="' + r[0] + '">' + icon(r[0]) + '<span>' + r[1] + '</span></div>';
  }).join('');
  function markRail() {
    var on = 'home';
    stack.forEach(function (s) { if (ICONS[s.screen]) on = s.screen; });
    rail.querySelectorAll('.f').forEach(function (el) { el.classList.toggle('on', el.dataset.go === on); });
    rail.classList.toggle('hidden', stack[stack.length - 1].screen === 'login');
  }

  var turn = 0; // a slow page must not replace the one opened after it
  async function render(focusKey) {
    var top = stack[stack.length - 1], mine = ++turn, html;
    markRail();
    io.disconnect();
    view.innerHTML = '<div class="loading">Loading…</div>';
    try {
      html = await screens[top.screen](top.arg || {});
    } catch (e) {
      if (mine !== turn) return;
      if (!api.loggedIn && top.screen !== 'login') { stack = [{ screen: 'login' }]; return render(); }
      html = '<div class="error"><p>' + esc(e.message) + '</p>' + btn('retry', '', 'Try again', 'data-retry="1"') + '</div>';
    }
    if (mine !== turn) return;
    view.innerHTML = html;
    view.scrollTop = 0;
    lazy();
    if (stash.next && top.screen === 'detail') { // open the season at the episode to watch next
      var n = view.querySelector('#eps [data-ep="' + stash.next.Id + '"]');
      if (n) n.parentNode.scrollLeft = n.offsetLeft - n.parentNode.firstChild.offsetLeft;
    }
    var el = focusKey && view.querySelector('[data-k="' + focusKey + '"]');
    if (el) nav.set(el); else nav.first();
  }

  function remember() { if (stack.length && nav.cur && view.contains(nav.cur)) stack[stack.length - 1].focusKey = nav.cur.dataset.k; }
  function go(screen, arg) {
    remember();
    stack.push({ screen: screen, arg: arg });
    render();
  }
  function reset(screen) { stack = [{ screen: screen }]; render(); }

  function back() {
    if (stack.length > 1) { stack.pop(); render(stack[stack.length - 1].focusKey); return; }
    if (!again('Press Back again to exit PR1ME')) return;
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { }
  }

  async function play(id, startTicks, server) {
    remember();
    try {
      var it = await api.item(id);
      // Never convert without asking: open the page that has the button.
      if (!server && it.MediaSources && it.MediaSources[0] && player.badVideo(it.MediaSources[0])) return go('detail', { id: id });
      player.start(it, startTicks / 10000, server);
    } catch (e) { toast(e.message); }
  }

  async function toggle(el, flag) {
    var ud = stash.item.UserData = stash.item.UserData || {}, on = !ud[flag];
    try {
      await (flag === 'Played' ? api.setPlayed : api.setFavorite)(stash.item.Id, on);
      ud[flag] = on;
      if (flag === 'Played') return render(el.dataset.k); // progress and episode ticks change too
      el.classList.toggle('active', on);
      el.querySelector('span').textContent = on ? 'Favourite' : 'Add favourite';
    } catch (e) { toast(e.message); }
  }

  async function signIn(el) {
    el.textContent = 'Signing in…';
    try {
      await api.login(document.getElementById('srv').value, document.getElementById('usr').value, document.getElementById('pw').value);
      reset('home');
    } catch (err) { el.textContent = 'Sign in'; toast(err.message); }
  }

  async function moreOfLibrary(el) {
    var g = document.getElementById('grid');
    var page = await api.browse(stack[stack.length - 1].arg.id, +g.dataset.loaded);
    el.insertAdjacentHTML('beforebegin', grid(page.items));
    g.dataset.loaded = +g.dataset.loaded + page.items.length;
    if (+g.dataset.loaded >= page.total || !page.items.length) el.remove();
    lazy();
    nav.set(page.items.length ? g.querySelector('[data-k="' + page.items[0].Id + '"]') : g.lastElementChild);
  }

  async function olderHistory() {
    var added = await loadHistory(), box = document.getElementById('days');
    box.innerHTML = historyHtml();
    lazy();
    nav.set((added[0] && box.querySelector('[data-k="' + added[0].Id + '"]')) || box.querySelector('.f'));
  }

  // One click handler for every screen (OK on the remote = click).
  async function onClick(e) {
    var el = e.target.closest('.f');
    if (!el) return;
    var d = el.dataset, top = stack[stack.length - 1];
    try {
      if (d.go === 'home') reset('home');
      else if (d.go === 'logout') { api.logout(); reset('login'); }
      else if (d.go) {
        if (top.screen === d.go) return nav.first();
        stack = stack.slice(0, 1);
        go(d.go, d.go === 'history' ? { types: 'Movie,Episode' } : {});
      }
      else if (el.id === 'go') signIn(el);
      else if (el.id === 'more') await moreOfLibrary(el);
      else if (d.retry) render();
      else if (d.older) await olderHistory();
      else if (d.types) { top.arg.types = d.types; render(d.k); }
      else if (d.flag) toggle(el, d.flag);
      else if (d.season) { top.arg.season = d.season; render(d.k); }
      else if (d.person) go('person', { id: d.person, name: el.querySelector('.name').textContent });
      else if (d.play !== undefined) play(stash.item.Id, +d.play, !!d.server);
      else if (d.ep) play(d.ep, +d.pos);
      else if (/^(Movie|Series|Video|MusicVideo|Episode)$/.test(d.type)) {
        if (top.screen === 'home' && el.querySelector('.prog')) { // Continue watching starts at once
          var it = await api.item(d.id);
          return play(d.id, position(it));
        }
        go('detail', { id: d.id });
      }
      else if (d.type) go('library', { id: d.id, name: el.querySelector('.name').textContent }); // libraries, folders, collections
    } catch (err) { toast(err.message); }
  }
  view.addEventListener('click', onClick);
  rail.addEventListener('click', onClick);

  view.addEventListener('change', function (e) {
    if (e.target.id !== 'q') return;
    stack[stack.length - 1].arg.q = e.target.value.trim();
    render('q');
  });

  setInterval(function () { var c = document.getElementById('clock'); if (c) c.textContent = time(new Date()); }, 20000);

  return {
    toast: toast, again: again, back: back, go: go,
    refresh: function () { render(stack[stack.length - 1].focusKey); }
  };
})();

app.go(api.loggedIn ? 'home' : 'login');
