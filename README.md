# the film wall

A small wall of films for a small person. A grown-up pins a YouTube playlist; the child sees only those films, as taped polaroids in the sketchbook style of the marketing site, and taps one to watch it. Nothing plays by itself: when a film ends, the wall comes back and the child picks the next one.

## Run it

```
cd playlist-app
python3 serve.py
# open http://127.0.0.1:4243/
```

Press and hold **for grown-ups** at the bottom of the wall (1.2 s) to open setup. Paste a playlist link, press *pin it to the wall*, go back to the wall.

Setup is not a security feature; it is a speed bump for a two-year-old. On an iPad, use Guided Access to lock the device to the app.

## Two ways to play

**Embedded (default).** Films play in a YouTube iframe with no YouTube controls. A transparent shield sits over the whole frame so nothing inside it can be tapped: a tap on the film pauses or resumes, and a big handwritten *back to the wall* sits underneath. The iframe is deliberately taller than the frame so YouTube's title bar and "more videos" strip fall outside the visible area. When YouTube reports the film has ended, the theatre closes before any end screen can appear. Needs internet.

**Kept offline.** In setup, *keep a copy of every film* downloads the playlist to `films/<videoId>.mp4` (720p) with a jpg thumbnail, using `yt-dlp`. Kept films play through a plain `<video>` element: no YouTube at all, no adverts, works with the wifi off (as long as the Mac serving the app is reachable), and keeps working if the video is later taken down. Films with a copy show a small *kept* mark on their polaroid.

`yt-dlp` breaks whenever YouTube changes something; if downloads fail with a 403, `brew upgrade yt-dlp` is nearly always the fix.

## On an iPad (today's prototype)

```
python3 serve.py --lan
```

It prints an address like `http://192.168.1.20:4243/`. Open that in Safari on the iPad, then Share → *Add to Home Screen*. It launches full screen with the paper icon, like an app. The Mac needs to stay on and on the same wifi; that is the limit of this prototype, and it is what a real iPad app would remove.

## Toward a real iPad app

The web app is already the whole product; wrapping it is the small part. Two reasonable routes, in order of effort:

1. **Capacitor wrapper.** Put `index.html`, `style.css`, `app.js` in a Capacitor project, and replace `serve.py` with a small native plugin (or a bundled library reader) so the playlist is read on the device and films are stored in the app's documents folder. The kid-facing UI stays exactly as it is.
2. **SwiftUI rewrite.** Same screens (wall, theatre, gated setup) with `AVPlayer` for kept films and a `WKWebView` for embedded ones. More work, most native feel.

Either way, "keep a copy" on-device is the part that needs thought: downloading YouTube videos inside an App Store app is against YouTube's terms, so a shipped app would most likely embed only, or let a parent sync kept copies from the Mac.

## Files

```
serve.py              static server + /api/playlist, /api/library, /api/download
index.html            wall, setup, theatre
style.css             sketchbook styles (shares the marketing site's palette and paper)
app.js                behaviour
manifest.webmanifest  home-screen metadata for iPad
icon.svg              home-screen icon
library.json          the pinned playlists (created on first pin; ignored by git)
films/                kept copies (ignored by git)
```

## Sharing it with another family (static hosting)

The app is published from the public repo `jessocean/film-wall` at **https://openimmanence.org/film-wall/** (GitHub Pages; the account's custom domain applies to every project site). `./deploy.sh` pushes the current files there.

Hosted as plain static files (GitHub Pages, Netlify, Cloudflare Pages) the app still works without `serve.py`: it lists the playlist through the YouTube iframe API, fetches titles through noembed, and saves the library in that browser's localStorage. Each device keeps its own wall. Offline copies need the server.

To hand someone a wall with the films already on it, add the playlist id to the link:

```
https://openimmanence.org/film-wall/?list=PLxxxxxxxx
```

On arrival the playlist is pinned and the parameter is dropped from the address. They can then Add to Home Screen on the iPad and turn on Guided Access.

Limits of static mode: some playlists cannot be listed this way (YouTube reports error 150 and never returns the list; the McLaren test playlist is one), the shelf has no playlist title, and there are no runtimes. The server mode has none of these limits. It does not work from `file://` because YouTube's player refuses to load without an http origin.
