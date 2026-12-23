# PR1ME for Tizen

PR1ME, the direct-play Jellyfin client, for Samsung Tizen TVs (2017+, Tizen 3.0 and newer).
It's a plain HTML/JS TV app with no framework, so it stays light on low-end TVs. Video plays through Samsung **AVPlay**, the TV's hardware decoder, straight from the original file (`/Videos/{id}/stream?static=true`): nothing is transcoded.

The one exception is DTS / TrueHD audio. Samsung TVs made since 2018 cannot decode it. PR1ME picks another track in the same language when the file has one. Otherwise the server copies the video untouched and converts only the audio (HLS).

Video the TV has no decoder for (AV1 on most TVs before 2021, 10-bit H.264) cannot play directly. The detail page says so and offers "Play through the server", which converts the video to H.264 while you watch. That uses the server's CPU or GPU and its transcode folder; the temporary files are deleted when playback stops. It never starts without that button.

## What it does

- Sign in to a Jellyfin server
- Side bar: Home, Search, History, Settings
- Home: Continue watching, Next up, Libraries, Latest in each library, Favourites
- Movie, episode and show pages with media info, cast, watched / favourite buttons and "More like this"
- Watch history grouped by day
- Subtitle style for this TV (size, colour, outline, shadow, background, height), in Settings and in the player menu
- Player: OK to play or pause, ←/→ to seek 10s (hold for 30s, then 5 min, then 10 min steps), ⏪/⏩ to seek 30s, ↓ for tracks and subtitle style, ↑ to hide or show the controls, Back twice to stop
- Text subtitles (SRT/ASS/VTT, converted to SRT by the server). Picture subtitles (PGS/VobSub) are not shown.
- Progress is reported to Jellyfin. The next episode starts on its own.

## Install on the TV from your PC

### 1. Developer mode on the TV (once)
Apps → type `1 2 3 4 5` on the remote → Developer mode **On** → Host PC IP = your PC's IP → restart the TV.

### 2. A signing certificate (once)
Samsung TVs only install apps signed with a Samsung certificate made for your TV.
1. Install **Tizen Studio** and, in its Package Manager, add the *Samsung Certificate Extension*.
2. Open **Certificate Manager** → `+` → **Samsung** → **TV** → sign in with a Samsung account.
3. Create a new author certificate, then a distributor certificate. Add your TV's DUID: the installer
   prints it, or run `TizenSdb duid <tv-ip>`.
4. The files are saved in `C:\Users\<you>\SamsungCertificate\<profile name>\`:
   `author.p12`, `distributor.p12`, `device-profile.xml`. Optionally, put the password you chose in `password.txt` in that folder.

### 3. Install
The installer uses `TizenSdb` (the small sdb client that ships with Apps2Samsung / Jellyfin2Samsung). It finds it in
`C:\Program Files\Apps2Samsung\Assets\TizenSDB\` or in `tools\`, or you can pass `-Sdb <path>`.

```powershell
.\install.ps1 -TvIp 192.168.50.82 -CertDir "$env:USERPROFILE\SamsungCertificate\PR1ME"
```

It packages `app\` into `dist\PR1ME.wgt`, signs it, sends `device-profile.xml`, installs, and opens PR1ME on the TV.
`.\install.ps1 -BuildOnly` only builds the `.wgt`.

## Develop

Open `app/index.html` through any local web server (for example `python -m http.server -d app`). Arrow keys, Enter and Esc work like the remote.
Without AVPlay, the player falls back to `<video>`, so MKV/HEVC files only play on the TV.

Tizen 5.5 runs Chromium 69: use no `?.`, no `??`, and no flex `gap`.
