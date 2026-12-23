// Player. On the TV it uses Samsung AVPlay, the hardware decoder that plays MKV/MP4, H.264/HEVC, AAC/AC3/EAC3
// straight from the file. In a desktop browser (development only) it falls back to <video>.
var player = (function () {
  var $ = function (id) { return document.getElementById(id); };
  var IMAGE_SUBS = /pgs|dvd|dvb|vobsub/i;
  var NO_TV_AUDIO = /^(dts|truehd|mlp)/i; // Samsung TVs since 2018 have no DTS decoder

  // ---- engines: same small interface over AVPlay and <video>
  var avplay = (function () {
    var av = window.webapis && webapis.avplay;
    if (!av) return null;
    // AVPlay throws INVALID_STATE for commands sent while it is still loading or already closed.
    function live() { var s = av.getState(); return s === 'PLAYING' || s === 'PAUSED'; }
    function shut() { try { av.stop(); } catch (e) { } try { av.close(); } catch (e) { } }
    return {
      open: function (url, startMs, on) {
        shut(); // anything left open makes open() fail
        av.open(url);
        av.setDisplayRect(0, 0, 1920, 1080);
        av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
        av.setListener({
          onbufferingstart: function () { on.buffering(true); },
          onbufferingcomplete: function () { on.buffering(false); },
          onstreamcompleted: function () { on.ended(); },
          onerror: function (e) { on.error('Playback error: ' + e); }
        });
        av.prepareAsync(function () {
          var go = function () { av.play(); on.ready(); };
          if (startMs > 0) av.seekTo(startMs, go, go); else go();
        }, function (e) { on.error('This file could not be opened: ' + e); });
      },
      play: function () { if (live()) av.play(); },
      pause: function () { if (live()) av.pause(); },
      paused: function () { return av.getState() === 'PAUSED'; },
      seek: function (ms, done) { if (live()) av.seekTo(ms, done, done); }, // done also on failure: seekTo() checks where it landed
      time: function () { try { return av.getCurrentTime(); } catch (e) { return 0; } },
      duration: function () { try { return av.getDuration(); } catch (e) { return 0; } },
      // AVPlay numbers its tracks itself; the nth AUDIO track is the nth audio stream of the file.
      setAudio: function (nth) {
        var t = av.getTotalTrackInfo().filter(function (x) { return x.type === 'AUDIO'; })[nth];
        if (t) av.setSelectTrack('AUDIO', t.index);
      },
      stop: shut
    };
  })();

  var html5 = (function () {
    var v = $('html5video');
    return {
      open: function (url, startMs, on) {
        v.classList.remove('hidden');
        v.onwaiting = function () { on.buffering(true); };
        v.onplaying = function () { on.buffering(false); };
        v.onended = on.ended;
        v.onerror = function () { on.error('This browser cannot play the file (the TV can)'); };
        v.onloadedmetadata = function () { v.currentTime = startMs / 1000; v.play(); on.ready(); };
        v.src = url;
      },
      play: function () { v.play(); },
      pause: function () { v.pause(); },
      paused: function () { return v.paused; },
      seek: function (ms, done) { v.onseeked = done; v.currentTime = ms / 1000; },
      time: function () { return v.currentTime * 1000; },
      duration: function () { return (v.duration || 0) * 1000; },
      setAudio: function () { },
      stop: function () { v.pause(); v.removeAttribute('src'); v.load(); v.classList.add('hidden'); }
    };
  })();

  var eng = avplay || html5;

  // ---- state
  var active = false, closing = false; // one playback at a time: a double OK press must not open a second
  var item, source, audio, sub, viaServer = false, opening = 0, fixMode, sessionId, cues = [], timer, reportTimer, osdTimer, seekTarget = null, seekTimer;

  function streams(type) { return (source.MediaStreams || []).filter(function (s) { return s.Type === type; }); }
  function ticks(ms) { return Math.round(ms * 10000); }
  // The file's default track, unless the TV cannot decode it and the same language has one it can:
  // that keeps true direct play, with nothing converted on the server.
  function pickAudio(src) {
    var auds = (src.MediaStreams || []).filter(function (s) { return s.Type === 'Audio'; });
    var def = auds.filter(function (a) { return a.Index === src.DefaultAudioStreamIndex; })[0] || auds[0];
    if (!def || !NO_TV_AUDIO.test(def.Codec) || !def.Language || def.Language === 'und') return def; // unknown language: do not guess
    return auds.filter(function (a) {
      return !NO_TV_AUDIO.test(a.Codec) && a.Language === def.Language && !/comment|descri/i.test((a.Title || '') + (a.DisplayTitle || ''));
    })[0] || def;
  }
  // Name of the video format when this TV has no decoder for it, else ''. Newer TVs do play AV1, so ask the TV.
  function badVideo(src) {
    var v = (src.MediaStreams || []).filter(function (s) { return s.Type === 'Video'; })[0] || {};
    if (/^av1$/i.test(v.Codec) && !(window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="av01.0.08M.' + (v.BitDepth === 10 ? '10' : '08') + '"'))) return 'AV1';
    return /^h264$/i.test(v.Codec) && v.BitDepth === 10 ? '10-bit H.264' : '';
  }
  function converts(a) { return !!(a && NO_TV_AUDIO.test(a.Codec)); }
  function fmt(ms) {
    var t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function report(kind) {
    return api.report(kind, {
      ItemId: item.Id, MediaSourceId: source.Id, PlaySessionId: sessionId,
      PositionTicks: ticks(seekTarget !== null ? seekTarget : eng.time()), IsPaused: eng.paused(),
      PlayMethod: fixMode ? 'Transcode' : 'DirectPlay',
      AudioStreamIndex: audio ? audio.Index : undefined, SubtitleStreamIndex: sub ? sub.Index : -1
    });
  }

  // ---- subtitles: the server converts any text track to SubRip, drawn here over the video
  function parseSrt(txt) {
    var out = [];
    var t = function (s) { var p = s.trim().replace(',', '.').split(':'); return (+p[0] * 3600 + +p[1] * 60 + +p[2]) * 1000; };
    txt.replace(/\r/g, '').split(/\n\n+/).forEach(function (block) {
      var lines = block.split('\n');
      var i = lines[0].indexOf('-->') >= 0 ? 0 : 1;
      if (!lines[i] || lines[i].indexOf('-->') < 0) return;
      var se = lines[i].split('-->');
      out.push({ a: t(se[0]), b: t(se[1]), text: lines.slice(i + 1).join('<br>').replace(/<(?!br>|\/?[ib]>)[^>]*>/g, '').replace(/<(?!br>|\/?[ib]>)/g, '&lt;') });
    });
    return out;
  }

  function loadSub(s) {
    sub = s; cues = []; $('subs').innerHTML = '';
    if (!s) return;
    fetch(api.subtitleUrl(item.Id, source.Id, s.Index)).then(function (r) { return r.text(); })
      .then(function (txt) { if (sub === s) cues = parseSrt(txt); })
      .catch(function () { app.toast('Subtitle did not load'); });
  }

  var lastCue = null;
  function tick() {
    var now = seekTarget !== null ? seekTarget : eng.time(), dur = eng.duration();
    var c = null;
    for (var i = 0; i < cues.length; i++) if (cues[i].a <= now && now <= cues[i].b) { c = cues[i]; break; }
    if (c !== lastCue) { $('subs').innerHTML = c ? '<span>' + c.text + '</span>' : ''; lastCue = c; }
    if (!$('osd').classList.contains('hidden')) {
      $('osdFill').style.width = (dur ? now / dur * 100 : 0) + '%';
      $('osdTime').textContent = fmt(now);
      $('osdDur').textContent = dur ? '-' + fmt(dur - now) : '';
    }
  }

  function osd(show) {
    clearTimeout(osdTimer);
    $('osd').classList.toggle('hidden', !show);
    if (show) { tick(); osdTimer = setTimeout(function () { if (!eng.paused()) osd(false); }, 4000); }
  }

  // ---- open / close
  // server = true converts the whole video on the server. Only ever from the user's button.
  function start(it, startMs, server) {
    if (active) return;
    var src = (it.MediaSources || [])[0];
    if (!src) return app.toast('No playable file');
    active = true;
    item = it; source = src; viaServer = !!server;
    audio = pickAudio(source);
    var defSub = streams('Subtitle').filter(function (s) { return s.Index === source.DefaultSubtitleStreamIndex; })[0];
    sessionId = Date.now().toString(16);
    $('player').classList.remove('hidden');
    document.body.classList.add('playing');
    $('view').classList.add('hidden');
    $('osdTitle').textContent = it.Name;
    $('osdOver').textContent = it.SeriesName ? it.SeriesName + ' \u00b7 S' + it.ParentIndexNumber + ' E' + it.IndexNumber : (it.ProductionYear || '');
    nav.setHandler(onKey);
    loadSub(defSub && !IMAGE_SUBS.test(defSub.Codec) ? defSub : null);
    open(startMs || 0);
  }

  function open(startMs) {
    fixMode = viaServer || converts(audio); // fixMode: the server sends HLS
    $('osdInfo').textContent = (viaServer ? 'Converted by the server' : fixMode ? 'Direct video, audio converted' : 'Direct play') +
      (audio ? ' · ' + (audio.DisplayTitle || audio.Codec) : '');
    $('spinner').classList.remove('hidden');
    var on = {
      ready: function () {
        $('spinner').classList.add('hidden');
        // A refused track switch must not stop the timers below from starting.
        try { if (!fixMode && audio) eng.setAudio(streams('Audio').indexOf(audio)); } catch (e) { app.toast('Audio track could not be selected'); }
        report('');
        clearInterval(timer); timer = setInterval(tick, 250);
        clearInterval(reportTimer); reportTimer = setInterval(function () { report('/Progress'); }, 10000);
        osd(true);
      },
      buffering: function (b) { $('spinner').classList.toggle('hidden', !b); },
      ended: function () { close(true); },
      error: function (msg) {
        var bad = badVideo(source);
        app.toast(viaServer ? 'The server could not convert this video. ' + msg : bad ? 'This TV cannot play ' + bad + ' video' : msg);
        close(false);
      }
    };
    var go = function (url) { try { eng.open(url, startMs, on); } catch (e) { on.error('Playback error: ' + e.message); } };
    if (!viaServer) return go(fixMode ? api.audioFixUrl(item.Id, source.Id, audio.Index, sessionId) : api.streamUrl(source.Id));
    var mine = ++opening; // Back may be pressed before the server answers
    api.convert(item.Id, source.Id, audio ? audio.Index : undefined).then(function (c) {
      if (mine !== opening) return api.stopConvert(c.session);
      sessionId = c.session;
      go(c.url);
    }, function (e) { if (mine === opening) on.error(e.message); });
  }

  function teardown() {
    opening++;
    clearInterval(timer); clearInterval(reportTimer); clearTimeout(seekTimer); clearTimeout(checkTimer);
    eng.stop();
  }

  async function close(finished) {
    if (closing) return;
    closing = true;
    var stopped = report('/Stopped').catch(function () { }); // reads the position before the player closes
    teardown();
    await stopped;
    if (fixMode) await api.stopConvert(sessionId);
    seekTarget = null; cues = []; $('subs').innerHTML = ''; menu(false); osd(false); state('');
    $('spinner').classList.add('hidden');
    if (finished && item.Type === 'Episode') {
      var next = await nextEpisode().catch(function () { return null; });
      var bad = next && badVideo((next.MediaSources || [])[0] || {});
      if (bad && !viaServer) { app.toast('Next episode: this TV cannot play ' + bad + ' video'); next = null; }
      if (next) { active = closing = false; return start(next, 0, !!bad); }
    }
    active = closing = false;
    document.body.classList.remove('playing');
    $('player').classList.add('hidden');
    $('view').classList.remove('hidden');
    nav.setHandler(null);
    app.refresh();
  }

  async function nextEpisode() {
    var eps = await api.episodes(item.SeriesId);
    for (var i = 0; i < eps.length - 1; i++) if (eps[i].Id === item.Id) return api.item(eps[i + 1].Id);
    return null;
  }

  // Restart at the same spot, e.g. after picking a DTS track that needs the audio converted.
  function reopen() {
    var pos = eng.time();
    report('/Stopped');
    teardown();
    if (fixMode) api.stopConvert(sessionId);
    sessionId = Date.now().toString(16); // the old session's converted files must not be reused
    open(pos);
  }

  // ---- track menu
  function menu(show) {
    var m = $('menu');
    m.classList.toggle('hidden', !show);
    nav.setScope(show ? m : null);
    if (!show) { m.innerHTML = ''; return; }
    var html = '<h3>Audio</h3>';
    streams('Audio').forEach(function (a, i) {
      html += '<div class="f opt' + (a === audio ? ' on' : '') + '" data-a="' + i + '">' + esc(a.DisplayTitle || a.Codec) + '</div>';
    });
    html += '<h3>Subtitles</h3><div class="f opt' + (!sub ? ' on' : '') + '" data-s="-1">Off</div>';
    streams('Subtitle').forEach(function (s, i) {
      if (IMAGE_SUBS.test(s.Codec)) return;
      html += '<div class="f opt' + (s === sub ? ' on' : '') + '" data-s="' + i + '">' + esc(s.DisplayTitle || s.Language || 'Track ' + (i + 1)) + '</div>';
    });
    html += '<h3>Subtitle style</h3>' + subStyle.rows();
    m.innerHTML = html;
    m.onclick = function (e) {
      var el = e.target;
      if (el.dataset.a !== undefined) {
        var a = streams('Audio')[+el.dataset.a];
        var needFix = converts(a);
        audio = a;
        if (needFix || fixMode) reopen(); else eng.setAudio(+el.dataset.a);
      } else if (el.dataset.s !== undefined) {
        loadSub(el.dataset.s === '-1' ? null : streams('Subtitle')[+el.dataset.s]);
      }
      menu(false); osd(true);
    };
    nav.set(m.querySelector('.on') || m.querySelector('.f'));
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }

  // Big sign in the middle: paused, or how far the seek will jump.
  function state(txt) { $('state').textContent = txt; $('state').classList.toggle('hidden', !txt); }

  // Up hides the controls, also while paused, and brings them back.
  function controls(show) {
    osd(show);
    if (seekTarget === null) state(show && eng.paused() ? 'Paused' : '');
  }

  // A press moves `first` seconds. Holding the button speeds up: twice 30 s, twice 5 min, then 10 min a step.
  var STEPS = [30, 30, 300, 300, 600], holdAt = 0, step = 0;
  function seekKey(dir, held, first) {
    if (!held) { step = first === 30 ? 1 : 0; holdAt = Date.now(); return seekBy(dir * first * 1000); }
    if (Date.now() - holdAt < 500) return; // slow enough to let go in time
    holdAt = Date.now();
    var s = STEPS[Math.min(step, STEPS.length - 1)] - (step ? 0 : first); // the press itself is part of the first 30 s
    step++;
    seekBy(dir * s * 1000, true);
  }

  // Repeated presses add up; the TV seeks once, when the presses stop.
  function seekBy(ms, held) {
    var dur = eng.duration(), from = seekTarget !== null ? seekTarget : eng.time();
    // Big steps stop 30 s before the end, so holding the button does not finish the movie.
    var end = !dur ? Infinity : held ? Math.max(from, dur - 30000) : dur - 1000;
    seekTarget = Math.max(0, Math.min(end, from + ms));
    osd(true);
    var jump = seekTarget - eng.time();
    state((jump < 0 ? '\u2212' : '+') + fmt(Math.abs(jump)));
    clearTimeout(seekTimer);
    seekTimer = setTimeout(function () { var to = seekTarget; seekTarget = null; state(eng.paused() ? 'Paused' : ''); seekTo(to); }, 700);
  }

  // The TV cannot seek a file whose header does not lead to its index: it stays where it was, without an error.
  var checkTimer;
  function seekTo(to) {
    var from = eng.time();
    clearTimeout(checkTimer);
    eng.seek(to, function () {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(function () {
        var now = eng.time();
        // Under 20 s a jump may land on the picture it started from, which is normal.
        if (active && !fixMode && Math.abs(to - from) > 20000 && Math.abs(now - from) < Math.abs(now - to)) app.toast('The TV cannot seek in this file: its seek index is not readable');
      }, 1000);
    });
  }

  function toggle() {
    if (eng.paused()) { eng.play(); osd(true); state(''); } else { eng.pause(); osd(true); clearTimeout(osdTimer); state(eng.paused() ? 'Paused' : ''); }
    report('/Progress');
  }

  function onKey(k, held) {
    if (!$('menu').classList.contains('hidden')) {
      if (k === KEY.BACK) { menu(false); return true; }
      return false; // arrows / OK work the menu
    }
    switch (k) {
      case KEY.ENTER: case KEY.PLAYPAUSE: toggle(); break;
      case KEY.PLAY: if (eng.paused()) toggle(); break;
      case KEY.PAUSE: if (!eng.paused()) toggle(); break;
      case KEY.LEFT: seekKey(-1, held, 10); break;
      case KEY.RIGHT: seekKey(1, held, 10); break;
      case KEY.RW: seekKey(-1, held, 30); break;
      case KEY.FF: seekKey(1, held, 30); break;
      case KEY.UP: controls($('osd').classList.contains('hidden')); break;
      case KEY.DOWN: menu(true); break;
      case KEY.BACK: if (app.again('Press Back again to stop')) close(false); break;
      case KEY.STOP: close(false); break;
    }
    return true;
  }

  // Leaving the app (Home button) pauses playback.
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && item && !$('player').classList.contains('hidden') && !eng.paused()) { eng.pause(); state('Paused'); report('/Progress'); }
  });

  return { start: start, pickAudio: pickAudio, converts: converts, badVideo: badVideo };
})();
