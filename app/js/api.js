// Jellyfin client. Mirrors lib/api/jellyfin_api.dart of the main PR1ME app.
// ES2017 only (Tizen 5.5 runs Chromium 69): no ?. or ??.
var api = (function () {
  var s = localStorage;
  var st = {
    server: s.getItem('server') || '',
    token: s.getItem('token'),
    userId: s.getItem('userId'),
    userName: s.getItem('userName') || '',
    deviceId: s.getItem('deviceId')
  };
  if (!st.deviceId) {
    st.deviceId = 'tizen-' + Math.random().toString(16).slice(2) + Date.now().toString(16);
    s.setItem('deviceId', st.deviceId);
  }

  function auth() {
    return 'MediaBrowser Client="PR1ME", Device="Samsung TV", DeviceId="' + st.deviceId +
      '", Version="0.3.0"' + (st.token ? ', Token="' + st.token + '"' : '');
  }

  function qs(q) {
    if (!q) return '';
    var parts = [];
    for (var k in q) if (q[k] !== undefined && q[k] !== null) parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(q[k]));
    return parts.length ? '?' + parts.join('&') : '';
  }

  async function req(method, path, q, body) {
    var r = await fetch(st.server + path + qs(q), {
      method: method,
      headers: { 'Content-Type': 'application/json', 'Authorization': auth(), 'X-Emby-Authorization': auth() },
      body: body ? JSON.stringify(body) : undefined
    });
    if (r.status === 401 && st.token) { logout(); throw new Error('Signed out by the server'); }
    if (!r.ok) throw new Error('Server replied ' + r.status);
    var t = await r.text();
    return t ? JSON.parse(t) : null;
  }
  var get = function (p, q) { return req('GET', p, q); };
  var post = function (p, b) { return req('POST', p, null, b || {}).catch(function () {}); };

  var FIELDS = 'Overview,PrimaryImageAspectRatio,MediaSources,MediaStreams,Genres,ProductionYear';

  async function login(url, user, pw) {
    var srv = url.trim();
    if (srv.indexOf('://') < 0) srv = 'http://' + srv;
    srv = srv.replace(/\/+$/, '');
    st.server = srv; st.token = null;
    var j = await req('POST', '/Users/AuthenticateByName', null, { Username: user, Pw: pw })
      .catch(function (e) { throw new Error(/401/.test(e.message) ? 'Wrong username or password' : e.message); });
    st.token = j.AccessToken; st.userId = j.User.Id; st.userName = j.User.Name || '';
    s.setItem('server', srv); s.setItem('token', st.token); s.setItem('userId', st.userId); s.setItem('userName', st.userName);
  }

  function logout() {
    st.token = null; st.userId = null;
    s.removeItem('token'); s.removeItem('userId');
  }

  // Newer servers use the first path, older ones the second.
  function setFlag(path, oldPath, id, on) {
    var m = on ? 'POST' : 'DELETE';
    return req(m, path + id, { userId: st.userId }).catch(function (e) {
      if (!st.token) throw e;
      return req(m, u(oldPath + id));
    });
  }

  function items(j) { return (j && j.Items) || j || []; }
  function u(p) { return '/Users/' + st.userId + p; }

  return {
    get loggedIn() { return !!(st.token && st.server); },
    get server() { return st.server; },
    get userName() { return st.userName; },
    login: login,
    logout: logout,
    views: async function () { return items(await get(u('/Views'))); },
    resume: async function () { return items(await get(u('/Items/Resume'), { Limit: 16, MediaTypes: 'Video', Fields: FIELDS })); },
    nextUp: async function (seriesId) { return items(await get('/Shows/NextUp', { UserId: st.userId, SeriesId: seriesId, Limit: 16, Fields: FIELDS })); },
    latest: async function (parentId) { return items(await get(u('/Items/Latest'), { ParentId: parentId, Limit: 16, Fields: FIELDS })); },
    browse: async function (parentId, start) {
      var j = await get(u('/Items'), {
        ParentId: parentId, Recursive: true, IncludeItemTypes: 'Movie,Series,Video,MusicVideo',
        SortBy: 'SortName', StartIndex: start, Limit: 60, Fields: 'PrimaryImageAspectRatio,ProductionYear'
      });
      return { items: j.Items, total: j.TotalRecordCount };
    },
    favorites: async function () {
      return items(await get(u('/Items'), { Filters: 'IsFavorite', Recursive: true, IncludeItemTypes: 'Movie,Series', SortBy: 'SortName', Limit: 24 }));
    },
    similar: async function (id) { return items(await get('/Items/' + id + '/Similar', { userId: st.userId, limit: 14 })); },
    byPerson: async function (id) {
      return items(await get(u('/Items'), { PersonIds: id, Recursive: true, IncludeItemTypes: 'Movie,Series', SortBy: 'ProductionYear', SortOrder: 'Descending', Limit: 60 }));
    },
    // Newest first. The server also sends rows that were never played; the caller drops them.
    history: async function (types, start, limit) {
      return items(await get(u('/Items'), { Recursive: true, SortBy: 'DatePlayed', SortOrder: 'Descending', IncludeItemTypes: types, StartIndex: start, Limit: limit }));
    },
    setFavorite: function (id, on) { return setFlag('/UserFavoriteItems/', '/FavoriteItems/', id, on); },
    setPlayed: function (id, on) { return setFlag('/UserPlayedItems/', '/PlayedItems/', id, on); },
    search: async function (term) {
      return items(await get(u('/Items'), { SearchTerm: term, Recursive: true, IncludeItemTypes: 'Movie,Series,Episode', Limit: 40, Fields: FIELDS }));
    },
    item: function (id) { return get(u('/Items/' + id)); },
    seasons: async function (seriesId) { return items(await get('/Shows/' + seriesId + '/Seasons', { UserId: st.userId })); },
    episodes: async function (seriesId, seasonId) {
      return items(await get('/Shows/' + seriesId + '/Episodes', { UserId: st.userId, SeasonId: seasonId, Fields: FIELDS }));
    },
    image: function (id, type, h) {
      return st.server + '/Items/' + id + '/Images/' + (type || 'Primary') + '?maxHeight=' + (h || 360) + '&quality=80&api_key=' + st.token;
    },
    // Original file, untouched: the "never transcode" path. AVPlay decodes it in the TV's hardware.
    streamUrl: function (sourceId) {
      return st.server + '/Videos/' + sourceId + '/stream?static=true&MediaSourceId=' + sourceId + '&api_key=' + st.token;
    },
    // Video copied untouched, only the audio converted. For DTS/TrueHD, which Samsung TVs since 2018 cannot decode.
    audioFixUrl: function (itemId, sourceId, audioIndex, playSessionId) {
      return st.server + '/Videos/' + itemId + '/master.m3u8' + qs({
        MediaSourceId: sourceId, PlaySessionId: playSessionId, api_key: st.token, DeviceId: st.deviceId,
        VideoCodec: 'hevc,h264', AudioCodec: 'aac,ac3,eac3', AudioStreamIndex: audioIndex,
        AllowVideoStreamCopy: true, AllowAudioStreamCopy: false, TranscodingMaxAudioChannels: 6,
        SegmentContainer: 'ts', BreakOnNonKeyFrames: true
      });
    },
    // Full conversion to H.264, only when the user asks for it. The server builds the link: {url, session}.
    convert: async function (itemId, sourceId, audioIndex) {
      var j = await req('POST', '/Items/' + itemId + '/PlaybackInfo', null, {
        UserId: st.userId, MediaSourceId: sourceId, AudioStreamIndex: audioIndex, SubtitleStreamIndex: -1, // subtitles are drawn by the app
        MaxStreamingBitrate: 8000000, EnableDirectPlay: false, EnableDirectStream: false, EnableTranscoding: true, AllowVideoStreamCopy: false,
        DeviceProfile: {
          MaxStreamingBitrate: 8000000, DirectPlayProfiles: [],
          TranscodingProfiles: [{ Type: 'Video', Context: 'Streaming', Protocol: 'hls', Container: 'ts', VideoCodec: 'h264', AudioCodec: 'aac', MaxAudioChannels: '6' }],
          CodecProfiles: [{ Type: 'Video', Codec: 'h264', Conditions: [
            { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
            { Condition: 'LessThanEqual', Property: 'Width', Value: '1920', IsRequired: false },
            { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '41', IsRequired: false }] }],
          SubtitleProfiles: [{ Format: 'srt', Method: 'External' }]
        }
      });
      var src = j && j.MediaSources && j.MediaSources[0];
      if (!src || !src.TranscodingUrl) throw new Error('The server did not offer a converted stream');
      return { url: st.server + src.TranscodingUrl, session: j.PlaySessionId };
    },
    // Ends the conversion and deletes its temporary files.
    stopConvert: function (session) {
      return req('DELETE', '/Videos/ActiveEncodings', { deviceId: st.deviceId, playSessionId: session }).catch(function () { });
    },
    subtitleUrl: function (itemId, sourceId, index) {
      return st.server + '/Videos/' + itemId + '/' + sourceId + '/Subtitles/' + index + '/0/Stream.srt?api_key=' + st.token;
    },
    report: function (kind, body) { return post('/Sessions/Playing' + kind, body); }
  };
})();
