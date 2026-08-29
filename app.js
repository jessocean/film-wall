/* little films for little minds: the film wall
   - The wall: pinned playlists rendered as taped polaroids. Tap to play.
   - The theatre: one film in a frame. Our own shield swallows every tap
     so nothing inside the YouTube player is pressable. Tap = pause/resume.
     When the film ends, the wall comes back. Nothing plays by itself.
   - Setup (press and hold "for grown-ups"): paste a playlist link.
     With serve.py running, the list is read on the Mac (yt-dlp, or a page
     scrape) and the library is saved to library.json so every device on the
     wifi sees the same wall. Without it (plain static hosting) we fall back
     to the YouTube iframe API to list the playlist and save to localStorage.
*/

const $ = (sel) => document.querySelector(sel);

const state = {
  server: false,           // is serve.py answering?
  canDownload: false,      // does the server have yt-dlp?
  library: { playlists: [] },
  downloaded: new Set(),   // video ids with an mp4 in films/
  playing: null,           // { video, mode: "yt" | "local" }
  yt: null,                // YT.Player instance
  ytReady: null,           // promise resolving when the iframe API is loaded
  progressTimer: null,
  pollTimers: {},
};

// ─── Boot ─────────────────────────────────────────────────────

async function boot() {
  try {
    const r = await fetch("/api/ping", { cache: "no-store" });
    state.server = r.ok;
  } catch (_) {
    state.server = false;
  }
  await loadLibrary();
  renderWall();
  wireGate();
  wireSetup();
  wireTheatre();
  await pinFromAddress();
}

/* A link like  .../index.html?list=PLxxxx  pins that playlist on arrival,
   so a grown-up can hand another grown-up a single link with the films
   already on it. Already-pinned lists are left alone. */
async function pinFromAddress() {
  const pid = new URLSearchParams(location.search).get("list");
  if (!pid || !playlistIdFromUrl(pid)) return;
  const url = `https://www.youtube.com/playlist?list=${pid}`;
  if (!state.library.playlists.some((p) => p.id === pid)) {
    $("#wall-subtitle").textContent = "reading the playlist…";
    try {
      const pl = await fetchPlaylist(url);
      if (pl.videos.length) {
        state.library.playlists.push(pl);
        await saveLibrary();
      }
    } catch (err) {
      console.warn("could not pin from address", err);
    }
    renderWall();
  }
  // Drop the parameter so a reload does not re-read it.
  history.replaceState(null, "", location.pathname);
}

async function loadLibrary() {
  if (state.server) {
    try {
      const lib = await (await fetch("/api/library", { cache: "no-store" })).json();
      state.library = { playlists: lib.playlists || [] };
      state.downloaded = new Set(lib.downloaded || []);
      state.canDownload = !!lib.canDownload;
      return;
    } catch (_) { /* fall back to local */ }
  }
  try {
    const raw = localStorage.getItem("film-wall-library");
    if (raw) state.library = JSON.parse(raw);
  } catch (_) { /* private mode etc: empty wall */ }
}

async function saveLibrary() {
  try { localStorage.setItem("film-wall-library", JSON.stringify(state.library)); } catch (_) {}
  if (state.server) {
    try {
      await fetch("/api/library", { method: "PUT", body: JSON.stringify(state.library) });
    } catch (_) {}
  }
}

// ─── The wall ─────────────────────────────────────────────────

function cleanTitle(t) {
  // Handwriting fonts can't draw emoji and the tone is wrong on paper anyway.
  return (t || "")
    .replace(/[\p{Extended_Pictographic}️‍]/gu, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s*[|·•]\s*$/g, "")
    .trim();
}

function fmtDuration(s) {
  if (!s && s !== 0) return "";
  s = Math.round(s);
  const m = Math.floor(s / 60), sec = s % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function renderWall() {
  const shelves = $("#shelves");
  shelves.innerHTML = "";
  const lists = state.library.playlists;
  $("#empty").hidden = lists.length > 0;
  const total = lists.reduce((n, p) => n + p.videos.length, 0);
  $("#wall-subtitle").textContent = total
    ? `tap a picture to watch it · ${total} film${total === 1 ? "" : "s"} on the wall`
    : "tap a picture to watch it";

  for (const pl of lists) {
    const shelf = document.createElement("section");
    shelf.className = "shelf";
    shelf.innerHTML = `
      <div class="shelf-head">
        <h2 class="shelf-title"></h2>
        <span class="shelf-count"></span>
      </div>
      <div class="grid"></div>`;
    shelf.querySelector(".shelf-title").textContent = cleanTitle(pl.title) || "films";
    shelf.querySelector(".shelf-count").textContent = `${pl.videos.length} film${pl.videos.length === 1 ? "" : "s"}`;
    const grid = shelf.querySelector(".grid");
    for (const v of pl.videos) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "polaroid";
      b.setAttribute("aria-label", `play ${cleanTitle(v.title)}`);
      const kept = state.server && state.downloaded.has(v.id);
      const thumb = kept ? `films/${v.id}.jpg` : v.thumb;
      b.innerHTML = `
        <img class="photo" loading="lazy" decoding="async" draggable="false" alt="" />
        <figcaption></figcaption>
        ${kept ? `<span class="kept">kept</span>` : ""}
        <span class="runtime"></span>`;
      const img = b.querySelector("img");
      img.src = thumb;
      if (kept) img.onerror = () => { img.onerror = null; img.src = v.thumb; };
      b.querySelector("figcaption").textContent = cleanTitle(v.title);
      b.querySelector(".runtime").textContent = fmtDuration(v.duration);
      b.addEventListener("click", () => openTheatre(v));
      grid.appendChild(b);
    }
    shelves.appendChild(shelf);
  }
}

// ─── The gate: press and hold "for grown-ups" ─────────────────

function wireGate() {
  const btn = $("#grownups");
  let timer = null;
  const start = (e) => {
    e.preventDefault();
    btn.classList.add("holding");
    timer = setTimeout(() => { cancel(); showSetup(); }, 1200);
  };
  const cancel = () => {
    btn.classList.remove("holding");
    if (timer) { clearTimeout(timer); timer = null; }
  };
  btn.addEventListener("pointerdown", start);
  btn.addEventListener("pointerup", cancel);
  btn.addEventListener("pointerleave", cancel);
  btn.addEventListener("pointercancel", cancel);
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
  // Keyboard users: Enter opens it directly.
  btn.addEventListener("keydown", (e) => { if (e.key === "Enter") showSetup(); });
}

function showSetup() {
  $("#wall").hidden = true;
  $("#setup").hidden = false;
  window.scrollTo(0, 0);
  renderPinned();
  $("#pin-url").focus();
}

function showWall() {
  $("#setup").hidden = true;
  $("#wall").hidden = false;
  window.scrollTo(0, 0);
  renderWall();
}

// ─── Setup ────────────────────────────────────────────────────

function wireSetup() {
  $("#back-to-wall").addEventListener("click", (e) => { e.preventDefault(); showWall(); });
  $("#pin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = $("#pin-url").value.trim();
    const status = $("#pin-status");
    const btn = $("#pin-btn");
    status.className = "status";
    status.textContent = "reading the playlist…";
    btn.disabled = true;
    try {
      const pl = await fetchPlaylist(url);
      if (!pl.videos.length) throw new Error("that playlist seems to be empty, or private");
      const i = state.library.playlists.findIndex((p) => p.id === pl.id);
      if (i >= 0) state.library.playlists[i] = pl; else state.library.playlists.push(pl);
      await saveLibrary();
      status.className = "status ok";
      status.textContent = `pinned: ${cleanTitle(pl.title)}, ${pl.videos.length} films`;
      $("#pin-url").value = "";
      renderPinned();
    } catch (err) {
      status.className = "status";
      status.textContent = err.message || String(err);
    } finally {
      btn.disabled = false;
    }
  });
}

function playlistIdFromUrl(url) {
  const m = url.match(/[?&]list=([A-Za-z0-9_-]+)/);
  if (m) return m[1];
  if (/^(PL|UU|LL|FL|RD|OL)[A-Za-z0-9_-]+$/.test(url)) return url;
  return null;
}

async function fetchPlaylist(url) {
  const pid = playlistIdFromUrl(url);
  if (!pid) throw new Error("that does not look like a YouTube playlist link");
  if (state.server) {
    const r = await fetch(`/api/playlist?url=${encodeURIComponent(url)}`);
    const data = await r.json();
    if (data.error) throw new Error(data.error);
    data.url = url;
    return data;
  }
  return fetchPlaylistViaIframe(pid, url);
}

/* No server: ask the YouTube iframe API to cue the playlist, read the
   video ids back, then fetch titles one by one through noembed (a CORS
   friendly oEmbed relay). Needs http(s) hosting; will not work from file://. */
async function fetchPlaylistViaIframe(pid, url) {
  await loadYouTubeApi();
  const ids = await new Promise((resolve, reject) => {
    // A real-sized player parked off screen: YouTube refuses tiny embeds
    // (error 150) and then never reports the playlist.
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-3000px;top:0;width:640px;height:360px;pointer-events:none";
    document.body.appendChild(host);
    const timeout = setTimeout(() => { cleanup(); reject(new Error("YouTube did not answer; is the playlist public?")); }, 25000);
    let p, poll, errIndex = 0;
    const cleanup = () => { clearTimeout(timeout); clearInterval(poll); try { p && p.destroy(); } catch (_) {} host.remove(); };
    const startPolling = () => {
      let tries = 0;
      poll = setInterval(() => {
        const list = p.getPlaylist && p.getPlaylist();
        if (list && list.length) { cleanup(); resolve(list); }
        else if (++tries === 12) { try { p.cuePlaylist({ list: pid, listType: "playlist" }); } catch (_) {} }
        else if (tries > 80) { cleanup(); reject(new Error("could not read that playlist")); }
      }, 250);
    };
    p = new YT.Player(host, {
      width: 640, height: 360,
      playerVars: { listType: "playlist", list: pid, autoplay: 0, origin: location.origin },
      events: {
        onReady: startPolling,
        // Video-level errors (embedding disabled on one film, etc.) are not
        // fatal for listing: keep polling. Only a timeout or empty list fails.
        onError: (e) => {
          console.warn("iframe listing error", e.data);
          // An unembeddable film at the start blocks the listing: re-cue the
          // playlist from the next position and hope that one embeds.
          errIndex += 1;
          if (errIndex < 8) { try { p.cuePlaylist({ list: pid, listType: "playlist", index: errIndex }); } catch (_) {} }
        },
      },
    });
  });
  const videos = [];
  for (const id of ids) {
    let title = "";
    try {
      const r = await fetch(`https://noembed.com/embed?url=${encodeURIComponent("https://www.youtube.com/watch?v=" + id)}`);
      title = (await r.json()).title || "";
    } catch (_) {}
    videos.push({ id, title, duration: null, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` });
  }
  // No CORS-friendly source for the playlist's own title; the shelf falls
  // back to "films" when the title is blank.
  return { id: pid, title: "", url, videos };
}

function renderPinned() {
  const box = $("#pinned");
  box.innerHTML = "";
  for (const pl of state.library.playlists) {
    const el = document.createElement("div");
    el.className = "pinned-item";
    const first = pl.videos[0];
    const keptCount = pl.videos.filter((v) => state.downloaded.has(v.id)).length;
    el.innerHTML = `
      <img class="thumb" alt="" />
      <div>
        <p class="name"></p>
        <p class="meta"></p>
      </div>
      <div class="actions">
        <button type="button" class="linkbtn keep"></button>
        <button type="button" class="linkbtn refresh">re-read the playlist</button>
        <button type="button" class="linkbtn danger unpin">unpin</button>
        <span class="download-progress"></span>
      </div>`;
    if (first) el.querySelector(".thumb").src = first.thumb;
    el.querySelector(".name").textContent = cleanTitle(pl.title) || "playlist";
    el.querySelector(".meta").textContent =
      `${pl.videos.length} films` + (state.server && keptCount ? ` · ${keptCount} kept offline` : "");

    const keep = el.querySelector(".keep");
    if (!state.server) {
      keep.textContent = "keep a copy (needs serve.py)";
      keep.disabled = true;
    } else if (!state.canDownload) {
      keep.textContent = "keep a copy (needs yt-dlp)";
      keep.disabled = true;
    } else if (keptCount === pl.videos.length) {
      keep.textContent = "all kept offline";
      keep.disabled = true;
    } else {
      keep.textContent = "keep a copy of every film";
      keep.addEventListener("click", () => startDownload(pl, el));
    }
    el.querySelector(".refresh").addEventListener("click", async () => {
      const status = $("#pin-status");
      status.className = "status"; status.textContent = "re-reading…";
      try {
        const fresh = await fetchPlaylist(pl.url || `https://www.youtube.com/playlist?list=${pl.id}`);
        Object.assign(pl, fresh);
        await saveLibrary();
        status.className = "status ok"; status.textContent = `updated: ${pl.videos.length} films`;
        renderPinned();
      } catch (err) { status.textContent = err.message; }
    });
    el.querySelector(".unpin").addEventListener("click", async () => {
      state.library.playlists = state.library.playlists.filter((p) => p !== pl);
      await saveLibrary();
      renderPinned();
    });
    box.appendChild(el);
    if (state.pollTimers[pl.id]) pollDownload(pl, el);
  }
}

async function startDownload(pl, el) {
  await fetch(`/api/download?playlist=${encodeURIComponent(pl.id)}`, {
    method: "POST",
    body: JSON.stringify(pl.videos.map((v) => v.id)),
  });
  el.querySelector(".keep").disabled = true;
  el.querySelector(".keep").textContent = "keeping…";
  pollDownload(pl, el);
}

function pollDownload(pl, el) {
  clearInterval(state.pollTimers[pl.id]);
  const tick = async () => {
    try {
      const job = await (await fetch(`/api/download-status?playlist=${encodeURIComponent(pl.id)}`, { cache: "no-store" })).json();
      state.downloaded = new Set(job.downloaded || []);
      const prog = el.querySelector(".download-progress");
      if (job.state === "running") {
        prog.textContent = `${job.done} of ${job.total} kept`;
      } else {
        clearInterval(state.pollTimers[pl.id]);
        delete state.pollTimers[pl.id];
        prog.textContent = job.state === "error" ? `stopped: ${job.error}` : "";
        renderPinned();
      }
    } catch (_) {}
  };
  state.pollTimers[pl.id] = setInterval(tick, 2000);
  tick();
}

// ─── The theatre ──────────────────────────────────────────────

function loadYouTubeApi() {
  if (state.ytReady) return state.ytReady;
  state.ytReady = new Promise((resolve) => {
    if (window.YT && window.YT.Player) return resolve();
    window.onYouTubeIframeAPIReady = () => resolve();
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return state.ytReady;
}

function wireTheatre() {
  $("#theatre-close").addEventListener("click", closeTheatre);
  $("#shield").addEventListener("click", togglePause);
  document.addEventListener("keydown", (e) => {
    if ($("#theatre").hidden) return;
    if (e.key === "Escape") closeTheatre();
    if (e.key === " ") { e.preventDefault(); togglePause(); }
  });
  const local = $("#local-player");
  local.addEventListener("ended", closeTheatre);
  local.addEventListener("pause", () => { if (state.playing && !local.ended) showPaused(true); });
  local.addEventListener("play", () => showPaused(false));
  local.addEventListener("waiting", () => $("#loading-note").hidden = false);
  local.addEventListener("playing", () => $("#loading-note").hidden = true);
}

async function openTheatre(video) {
  const theatre = $("#theatre");
  const local = $("#local-player");
  theatre.hidden = false;
  document.body.style.overflow = "hidden";
  $("#theatre-caption").textContent = cleanTitle(video.title);
  $("#progress").style.width = "0%";
  showPaused(false);
  $("#loading-note").hidden = false;

  const mode = state.server && state.downloaded.has(video.id) ? "local" : "yt";
  state.playing = { video, mode };

  if (mode === "local") {
    $("#yt-player").style.display = "none";
    local.hidden = false;
    local.src = `films/${video.id}.mp4`;
    try { await local.play(); } catch (_) { showPaused(true); }
  } else {
    local.hidden = true;
    local.removeAttribute("src");
    $("#yt-player").style.display = "";
    await loadYouTubeApi();
    if (state.yt) {
      state.yt.loadVideoById(video.id);
    } else {
      state.yt = new YT.Player("yt-player", {
        videoId: video.id,
        playerVars: {
          autoplay: 1, controls: 0, rel: 0, fs: 0, disablekb: 1,
          iv_load_policy: 3, playsinline: 1, modestbranding: 1,
          origin: location.origin,
        },
        events: {
          onStateChange: (e) => {
            if (!state.playing || state.playing.mode !== "yt") return;
            if (e.data === YT.PlayerState.ENDED) closeTheatre();
            if (e.data === YT.PlayerState.PAUSED) showPaused(true);
            if (e.data === YT.PlayerState.PLAYING) { showPaused(false); $("#loading-note").hidden = true; }
            if (e.data === YT.PlayerState.BUFFERING) $("#loading-note").hidden = false;
          },
          onError: () => {
            $("#loading-note").hidden = true;
            $("#paused-note .annot").textContent = "this one won't play here";
            $("#paused-note").hidden = false;
          },
        },
      });
    }
  }
  clearInterval(state.progressTimer);
  state.progressTimer = setInterval(updateProgress, 500);
}

function updateProgress() {
  if (!state.playing) return;
  let cur = 0, dur = 0;
  if (state.playing.mode === "local") {
    const l = $("#local-player");
    cur = l.currentTime; dur = l.duration;
  } else if (state.yt && state.yt.getDuration) {
    cur = state.yt.getCurrentTime(); dur = state.yt.getDuration();
  }
  if (dur > 0) $("#progress").style.width = `${Math.min(100, (cur / dur) * 100)}%`;
}

function showPaused(on) {
  const note = $("#paused-note");
  note.querySelector(".annot").textContent = "paused · tap to keep going";
  note.hidden = !on;
  if (on) $("#loading-note").hidden = true;
}

function togglePause() {
  if (!state.playing) return;
  if (state.playing.mode === "local") {
    const l = $("#local-player");
    if (l.paused) l.play(); else l.pause();
    return;
  }
  if (!state.yt || !state.yt.getPlayerState) return;
  const s = state.yt.getPlayerState();
  if (s === YT.PlayerState.PLAYING || s === YT.PlayerState.BUFFERING) state.yt.pauseVideo();
  else state.yt.playVideo();
}

function closeTheatre() {
  clearInterval(state.progressTimer);
  state.playing = null;
  const local = $("#local-player");
  local.pause();
  local.removeAttribute("src");
  local.load();
  if (state.yt && state.yt.stopVideo) {
    try { state.yt.stopVideo(); } catch (_) {}
  }
  $("#theatre").hidden = true;
  document.body.style.overflow = "";
}

boot();
