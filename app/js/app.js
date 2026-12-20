// Screens. Each screen is an async function that returns HTML and may wire events after it is shown.
var app = (function () {
  var view = document.getElementById('view');
  var stack = []; // [{screen, arg, focusKey}]

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.add('hidden'); }, 4000);
  }

  // Load pictures only when they scroll into view: the TV has little memory.
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.isIntersecting) { e.target.src = e.target.dataset.src; io.unobserve(e.target); }
    });
  }, { rootMargin: '400px' });

  function sub(it) {
    if (it.Type === 'Episode') return 'S' + (it.ParentIndexNumber || '?') + 'E' + (it.IndexNumber || '?') + ' · ' + esc(it.SeriesName || '');
    return it.ProductionYear || '';
  }

  function card(it, wide) {
    var ud = it.UserData || {};
    var pct = it.RunTimeTicks && ud.PlaybackPositionTicks ? ud.PlaybackPositionTicks / it.RunTimeTicks * 100 : 0;
    var imgId = it.Id, type = 'Primary';
    if (wide && it.Type === 'Episode' && !(it.ImageTags && it.ImageTags.Primary)) { imgId = it.SeriesId; type = 'Backdrop'; }
    else if (wide && it.Type !== 'Episode' && it.BackdropImageTags && it.BackdropImageTags.length) type = 'Backdrop';
    return '<div class="f card' + (wide ? ' wide' : '') + '" data-k="' + it.Id + '" data-id="' + it.Id + '" data-type="' + it.Type + '">' +
      '<div class="pic"><img onerror="this.style.visibility=\'hidden\'" data-src="' + api.image(imgId, type, wide ? 240 : 330) + '">' +
      (pct ? '<div class="prog"><div style="width:' + pct + '%"></div></div>' : '') +
      (ud.Played ? '<div class="tick">✓</div>' : '') + '</div>' +
      '<div class="name">' + esc(it.Name) + '</div><div class="meta">' + sub(it) + '</div></div>';
  }

  function row(title, list, wide) {
    if (!list || !list.length) return '';
    return '<section><h2>' + esc(title) + '</h2><div class="row">' + list.map(function (it) { return card(it, wide); }).join('') + '</div></section>';
  }

  function header() {
    return '<header><img src="logo.png" class="logo"><span class="brand">PR1ME</span>' +
      '<div class="f btn small" data-k="nav-home" data-go="home">Home</div>' +
      '<div class="f btn small" data-k="nav-search" data-go="search">Search</div>' +
      '<div class="f btn small" data-k="nav-out" data-go="logout">Sign out</div></header>';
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
      var r = await Promise.all([api.resume(), api.nextUp(), api.views()]);
      var views = r[2].filter(function (v) { return /movies|tvshows|homevideos|musicvideos|^$/.test(v.CollectionType || ''); });
      var latest = await Promise.all(views.map(function (v) { return api.latest(v.Id).catch(function () { return []; }); }));
      return header() +
        row('Continue watching', r[0], true) +
        row('Next up', r[1], true) +
        row('Libraries', views.map(function (v) { v.Type = 'Library'; return v; }), true) +
        views.map(function (v, i) { return row('Latest in ' + v.Name, latest[i]); }).join('');
    },

    library: async function (arg) {
      var page = await api.browse(arg.id, 0);
      var more = page.total > page.items.length;
      return header() + '<h1 class="title">' + esc(arg.name) + '</h1><div class="grid" id="grid" data-loaded="' + page.items.length + '" data-total="' + page.total + '">' +
        page.items.map(function (it) { return card(it); }).join('') +
        (more ? '<div class="f card more" data-k="more" id="more"><div class="pic">More…</div></div>' : '') + '</div>';
    },

    detail: async function (arg) {
      var it = await api.item(arg.id);
      var ud = it.UserData || {};
      var resume = ud.PlaybackPositionTicks > 0;
      var bd = it.BackdropImageTags && it.BackdropImageTags.length ? it.Id : (it.ParentBackdropItemId || it.SeriesId);
      var src = (it.MediaSources || [])[0];
      var v = src && (src.MediaStreams || []).filter(function (s) { return s.Type === 'Video'; })[0];
      var facts = [it.ProductionYear, it.OfficialRating, it.RunTimeTicks ? Math.round(it.RunTimeTicks / 6e8) + ' min' : '',
        v ? (v.Height >= 2000 ? '4K' : v.Height >= 1000 ? '1080p' : v.Height + 'p') + ' ' + (v.Codec || '').toUpperCase() : '',
        src && src.Container ? src.Container.toUpperCase() : ''].filter(Boolean);
      var html = header() + (bd ? '<div class="backdrop" style="background-image:url(\'' + api.image(bd, 'Backdrop', 720) + '\')"></div>' : '') +
        '<div class="detail"><h1>' + esc(it.SeriesName ? it.SeriesName : it.Name) + '</h1>' +
        (it.SeriesName ? '<h2 class="dim">' + sub(it).replace(/ ·.*/, '') + ' · ' + esc(it.Name) + '</h2>' : '') +
        '<div class="facts">' + facts.map(esc).join(' · ') + '</div>' +
        '<p class="overview">' + esc(it.Overview || '') + '</p><div class="buttons">';
      if (it.Type === 'Series') {
        var seasons = await api.seasons(it.Id);
        html += seasons.map(function (s) { return '<div class="f btn" data-k="s' + s.Id + '" data-season="' + s.Id + '">' + esc(s.Name) + '</div>'; }).join('') + '</div><div id="eps"></div>';
        stash.seasons = seasons; stash.series = it;
      } else {
        html += resume ? '<div class="f btn" data-k="resume" data-play="' + ud.PlaybackPositionTicks + '">Resume ' + fmtTicks(ud.PlaybackPositionTicks) + '</div>' : '';
        html += '<div class="f btn" data-k="play" data-play="0">' + (resume ? 'From start' : 'Play') + '</div></div>';
      }
      stash.item = it;
      return html + '</div>';
    },

    search: async function () {
      return header() + '<div class="searchbox"><input class="f" id="q" data-k="q" placeholder="Search movies and shows"></div><div class="grid" id="results"></div>';
    }
  };

  var stash = {};
  function fmtTicks(t) {
    var s = Math.floor(t / 1e7), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return h ? h + 'h ' + m + 'm' : m + 'm';
  }

  function lazy() { view.querySelectorAll('img[data-src]').forEach(function (i) { if (!i.src) io.observe(i); }); }

  async function render(focusKey) {
    var top = stack[stack.length - 1];
    view.innerHTML = '<div class="loading">Loading…</div>';
    try {
      view.innerHTML = await screens[top.screen](top.arg);
    } catch (e) {
      if (!api.loggedIn && top.screen !== 'login') { stack = [{ screen: 'login' }]; return render(); }
      view.innerHTML = header() + '<div class="error"><p>' + esc(e.message) + '</p><div class="f btn" data-k="retry" id="retry">Try again</div></div>';
    }
    view.scrollTop = 0;
    lazy();
    var el = focusKey && view.querySelector('[data-k="' + focusKey + '"]');
    el = el || view.querySelector(':not(header) > .f'); // the content, not the menu bar
    if (el) nav.set(el); else nav.first();
  }

  function go(screen, arg) {
    if (stack.length) stack[stack.length - 1].focusKey = nav.cur && nav.cur.dataset.k;
    stack.push({ screen: screen, arg: arg });
    render();
  }

  function back() {
    if (stack.length > 1) { stack.pop(); render(stack[stack.length - 1].focusKey); return; }
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { }
  }

  async function play(id, startTicks) {
    try { player.start(await api.item(id), startTicks / 10000); } catch (e) { toast(e.message); }
  }

  async function showEpisodes(seasonId) {
    var eps = await api.episodes(stash.series.Id, seasonId);
    var box = document.getElementById('eps');
    box.innerHTML = '<div class="eplist">' + eps.map(function (e) {
      var ud = e.UserData || {};
      return '<div class="f ep" data-k="e' + e.Id + '" data-ep="' + e.Id + '" data-pos="' + (ud.PlaybackPositionTicks || 0) + '">' +
        '<img onerror="this.style.visibility=\'hidden\'" data-src="' + api.image(e.Id, 'Primary', 180) + '"><div><b>' + (e.IndexNumber || '') + '. ' + esc(e.Name) + (ud.Played ? ' ✓' : '') + '</b>' +
        '<p>' + esc((e.Overview || '').slice(0, 220)) + '</p></div></div>';
    }).join('') + '</div>';
    lazy();
    var f = box.querySelector('.ep'); if (f) nav.set(f);
  }

  // One click handler for every screen (OK on the remote = click).
  view.addEventListener('click', async function (e) {
    var el = e.target.closest('.f');
    if (!el) return;
    var d = el.dataset;
    if (d.go === 'home') { stack = [{ screen: 'home' }]; render(); }
    else if (d.go === 'search') go('search');
    else if (d.go === 'logout') { api.logout(); stack = [{ screen: 'login' }]; render(); }
    else if (el.id === 'go') {
      el.textContent = 'Signing in…';
      try {
        await api.login(document.getElementById('srv').value, document.getElementById('usr').value, document.getElementById('pw').value);
        stack = [{ screen: 'home' }]; render();
      } catch (err) { el.textContent = 'Sign in'; toast(err.message); }
    }
    else if (el.id === 'retry') render();
    else if (el.id === 'more') {
      var grid = document.getElementById('grid'), top = stack[stack.length - 1];
      var page = await api.browse(top.arg.id, +grid.dataset.loaded);
      el.insertAdjacentHTML('beforebegin', page.items.map(function (it) { return card(it); }).join(''));
      grid.dataset.loaded = +grid.dataset.loaded + page.items.length;
      var firstNew = el.previousElementSibling && grid.children[grid.children.length - 1 - page.items.length];
      if (+grid.dataset.loaded >= page.total) el.remove();
      lazy(); if (firstNew) nav.set(firstNew);
    }
    else if (d.type === 'Library') go('library', { id: d.id, name: el.querySelector('.name').textContent });
    else if (d.type === 'Movie' || d.type === 'Series' || d.type === 'Video' || d.type === 'MusicVideo') go('detail', { id: d.id });
    else if (d.type === 'Episode') {
      var it = await api.item(d.id).catch(function () { return null; });
      if (it && it.UserData && it.UserData.PlaybackPositionTicks) play(d.id, it.UserData.PlaybackPositionTicks);
      else go('detail', { id: d.id });
    }
    else if (d.type) go('library', { id: d.id, name: el.querySelector('.name').textContent }); // folders, collections
    else if (d.play !== undefined) play(stash.item.Id, +d.play);
    else if (d.season) showEpisodes(d.season);
    else if (d.ep) play(d.ep, +d.pos);
  });

  view.addEventListener('change', async function (e) {
    if (e.target.id !== 'q' || !e.target.value.trim()) return;
    var list = await api.search(e.target.value.trim()).catch(function (err) { toast(err.message); return []; });
    var box = document.getElementById('results');
    box.innerHTML = list.length ? list.map(function (it) { return card(it); }).join('') : '<p class="dim">Nothing found</p>';
    lazy();
  });

  return {
    toast: toast, back: back, go: go,
    refresh: function () { render(nav.cur && nav.cur.dataset.k); }
  };
})();

app.go(api.loggedIn ? 'home' : 'login');
