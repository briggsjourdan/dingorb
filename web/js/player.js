(() => {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;

  const COOKIE = 'dingo_player';
  const CACHE_KEY = 'dingorb-previews-v3';
  const DEFAULT_VOLUME = 20;
  const FADE_IN_MS = 3000;
  const RESUME_FADE_MS = 800;
  const FADE_OUT_MS = 500;
  const END_FADE_S = 3;
  const START_DELAY_MS = 600;
  const NO_PREVIEW_TTL = 10 * 60 * 1000;
  const POOL_SIZE = 5;

  function readPrefs() {
    const raw = document.cookie.split(';').map(c => c.trim()).find(c => c.startsWith(COOKIE + '='));
    let p = {};
    try { if (raw) p = JSON.parse(decodeURIComponent(raw.slice(COOKIE.length + 1))); } catch (_) {}
    const v = Number(p.v);
    return {
      volume: Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : DEFAULT_VOLUME,
      muted: p.m === 1,
      autoplay: p.a === 1
    };
  }
  const prefs = readPrefs();
  function savePrefs() {
    const value = encodeURIComponent(JSON.stringify({ v: prefs.volume, m: prefs.muted ? 1 : 0, a: prefs.autoplay ? 1 : 0 }));
    document.cookie = `${COOKIE}=${value}; Max-Age=31536000; path=/; SameSite=Lax`;
  }

  try { localStorage.removeItem('dingorb-previews'); localStorage.removeItem('dingorb-previews-v2'); } catch (_) {}
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (_) { cache = {}; }
  function saveCache() {
    const now = Date.now();
    for (const k of Object.keys(cache)) if (!cache[k] || cache[k].expires <= now) delete cache[k];
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (_) {}
  }
  saveCache();

  const keyOf = (kind, id, v) => `${kind}:${id}:${String(v || '').replace(/[^\w-]/g, '')}`;

  const lookups = new Map();
  function lookup(key) {
    const hit = cache[key];
    if (hit && hit.expires > Date.now()) return Promise.resolve(hit.data);
    if (lookups.has(key)) return lookups.get(key);
    const [kind, id, v] = key.split(':');
    const job = fetch(`/api/preview/${kind}/${encodeURIComponent(id)}${v ? `?v=${encodeURIComponent(v)}` : ''}`)
      .then(res => {
        if (!res.ok) throw new Error('lookup failed');
        return res.json();
      })
      .then(json => {
        const data = json && json.preview ? json : null;
        cache[key] = { data, expires: data ? data.expires : Date.now() + NO_PREVIEW_TTL };
        saveCache();
        return data;
      })
      .finally(() => lookups.delete(key));
    lookups.set(key, job);
    return job;
  }

  const pool = new Map();
  function audioFor(key, url) {
    const have = pool.get(key);
    if (have && have.src === url) {
      pool.delete(key);
      pool.set(key, have);
      return have;
    }
    const a = new Audio();
    a.preload = 'auto';
    a.src = url;
    pool.set(key, a);
    while (pool.size > POOL_SIZE) {
      const [oldKey, oldAudio] = pool.entries().next().value;
      if (current && current.audio === oldAudio) {
        pool.delete(oldKey);
        pool.set(oldKey, oldAudio);
        if (pool.size <= POOL_SIZE) break;
        continue;
      }
      oldAudio.removeAttribute('src');
      oldAudio.load();
      pool.delete(oldKey);
    }
    return a;
  }

  nav.classList.add('has-player');
  const bar = document.createElement('div');
  bar.className = 'np is-idle';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Song preview');
  bar.innerHTML = `
    <button type="button" class="np-btn np-play" aria-label="Play preview" disabled><i class="fas fa-play"></i></button>
    <div class="np-info">
      <div class="np-text"><span class="np-title">Select a song to hear a preview</span><span class="np-artist"></span></div>
      <div class="np-progress"><span></span></div>
    </div>
    <button type="button" class="np-btn np-mute" aria-label="Mute"><i class="fas fa-volume-low"></i></button>
    <input type="range" class="np-volume" min="0" max="100" step="1" aria-label="Preview volume">
    <button type="button" class="np-auto" aria-pressed="false" title="Play a preview whenever you select a song">AUTO</button>
    <a class="np-credit" href="https://www.deezer.com" target="_blank" rel="noopener" title="Previews from Deezer">Deezer</a>`;
  const brandSide = nav.querySelector('nav');
  if (brandSide && brandSide.nextSibling) nav.insertBefore(bar, brandSide.nextSibling);
  else nav.appendChild(bar);

  const playBtn = bar.querySelector('.np-play');
  const playIcon = playBtn.querySelector('i');
  const titleEl = bar.querySelector('.np-title');
  const artistEl = bar.querySelector('.np-artist');
  const progressEl = bar.querySelector('.np-progress span');
  const muteBtn = bar.querySelector('.np-mute');
  const muteIcon = muteBtn.querySelector('i');
  const volumeEl = bar.querySelector('.np-volume');
  const autoBtn = bar.querySelector('.np-auto');
  const creditEl = bar.querySelector('.np-credit');

  let current = null;
  let cueTimer = null;
  let cueToken = 0;
  let fade = null;
  let gain = 0;
  let rafId = null;

  const ease = (t) => 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, t))) / 2;

  function applyVolume() {
    if (!current || !current.audio) return;
    const a = current.audio;
    let endGain = 1;
    if (a.duration && Number.isFinite(a.duration)) {
      endGain = Math.min(1, Math.max(0, (a.duration - a.currentTime) / END_FADE_S));
    }
    a.muted = prefs.muted;
    a.volume = Math.min(1, Math.max(0, (prefs.volume / 100) * gain * endGain));
  }

  function tick(now) {
    rafId = null;
    if (fade) {
      const t = (now - fade.start) / fade.ms;
      gain = fade.from + (fade.to - fade.from) * ease(t);
      if (t >= 1) {
        gain = fade.to;
        const done = fade.done;
        fade = null;
        if (done) done();
      }
    }
    applyVolume();
    if (current && current.audio && current.audio.duration) {
      progressEl.style.width = `${Math.min(100, (current.audio.currentTime / current.audio.duration) * 100)}%`;
    }
    if (fade || (current && current.audio && !current.audio.paused)) rafId = requestAnimationFrame(tick);
  }
  const kick = () => { if (!rafId) rafId = requestAnimationFrame(tick); };

  function fadeTo(to, ms, done) {
    fade = { from: gain, to, ms: Math.max(1, ms), start: performance.now(), done };
    kick();
  }

  function paintButtons() {
    const a = current && current.audio;
    const playing = a && !a.paused;
    playBtn.disabled = !a;
    const ended = a && a.ended;
    playIcon.className = playing ? 'fas fa-pause' : ended ? 'fas fa-rotate-right' : 'fas fa-play';
    playBtn.setAttribute('aria-label', playing ? 'Pause preview' : 'Play preview');
    bar.classList.toggle('is-playing', !!playing);
    const icon = prefs.muted || prefs.volume === 0 ? 'fa-volume-xmark' : prefs.volume < 50 ? 'fa-volume-low' : 'fa-volume-high';
    muteIcon.className = `fas ${icon}`;
    muteBtn.setAttribute('aria-label', prefs.muted ? 'Unmute' : 'Mute');
    muteBtn.classList.toggle('on', prefs.muted);
    volumeEl.value = prefs.volume;
    volumeEl.style.setProperty('--fill', `${prefs.volume}%`);
    autoBtn.setAttribute('aria-pressed', String(prefs.autoplay));
    autoBtn.classList.toggle('on', prefs.autoplay);
  }

  function setText(title, artist, state) {
    titleEl.textContent = title;
    artistEl.textContent = artist ? ` · ${artist}` : '';
    bar.title = artist ? `${title} · ${artist}` : title;
    bar.classList.toggle('is-idle', state === 'idle');
    bar.classList.toggle('is-missing', state === 'missing');
    bar.classList.toggle('is-loading', state === 'loading');
  }

  function stopCurrent(ms = FADE_OUT_MS) {
    const old = current;
    current = null;
    progressEl.style.width = '0%';
    if (!old || !old.audio) { fade = null; gain = 0; paintButtons(); return; }
    const a = old.audio;
    a.onplay = a.onpause = a.onended = null;
    if (a.paused) { fade = null; gain = 0; paintButtons(); return; }
    const startVol = a.volume;
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      a.volume = startVol * (1 - ease(t));
      if (t < 1) requestAnimationFrame(step);
      else { a.pause(); a.currentTime = 0; }
    };
    requestAnimationFrame(step);
    fade = null;
    gain = 0;
    paintButtons();
  }

  function start(fadeMs) {
    if (!current || !current.audio) return;
    const a = current.audio;
    if (a.ended || (a.duration && a.currentTime >= a.duration - 0.05)) a.currentTime = 0;
    gain = 0;
    applyVolume();
    const p = a.play();
    if (p && p.catch) {
      p.catch(() => {
        bar.classList.add('needs-click');
        paintButtons();
      });
    }
    bar.classList.remove('needs-click');
    fadeTo(1, fadeMs);
  }

  function attach(entry) {
    const a = entry.audio;
    a.onplay = () => { paintButtons(); kick(); };
    a.onpause = () => paintButtons();
    a.onended = () => { progressEl.style.width = '100%'; paintButtons(); };
  }

  function cue(kind, id, info = {}) {
    const key = keyOf(kind, id, info.v);
    if (current && current.key === key) {
      if (bar.classList.contains('needs-click') && current.audio && current.audio.paused) start(FADE_IN_MS);
      return;
    }
    clearTimeout(cueTimer);
    const token = ++cueToken;
    stopCurrent();
    setText(info.title || 'Loading…', info.artist || '', 'loading');
    creditEl.href = 'https://www.deezer.com';
    cueTimer = setTimeout(async () => {
      (info.next || []).forEach(n => prefetch(kind, n.id, n.v));
      let data = null;
      try { data = await lookup(key); } catch (_) { data = undefined; }
      if (token !== cueToken) return;
      if (data === undefined) { setText('Preview unavailable right now', '', 'missing'); return; }
      if (!data || !data.preview) { setText(info.title || 'No preview', info.title ? 'no preview' : '', 'missing'); return; }
      current = { key, data, audio: audioFor(key, data.preview) };
      attach(current);
      setText(info.title || data.title, info.artist || data.artist, 'ready');
      creditEl.href = data.link || 'https://www.deezer.com';
      paintButtons();
      if (prefs.autoplay) start(FADE_IN_MS);
    }, START_DELAY_MS);
  }

  function prefetch(kind, id, v) {
    const key = keyOf(kind, id, v);
    lookup(key).then(data => { if (data && data.preview) audioFor(key, data.preview); }).catch(() => {});
  }

  let hoverTimer = null;
  function prefetchSoon(kind, id, v) {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => prefetch(kind, id, v), 150);
  }

  function pause() {
    if (!current || !current.audio || current.audio.paused) return;
    const a = current.audio;
    fadeTo(0, 300, () => a.pause());
  }

  playBtn.addEventListener('click', () => {
    if (!current || !current.audio) return;
    const a = current.audio;
    if (a.paused) start(a.currentTime > 0.2 && !a.ended ? RESUME_FADE_MS : FADE_IN_MS);
    else pause();
  });

  muteBtn.addEventListener('click', () => {
    prefs.muted = !prefs.muted;
    if (!prefs.muted && prefs.volume === 0) prefs.volume = DEFAULT_VOLUME;
    savePrefs();
    if (!prefs.muted && current && current.audio && !current.audio.paused) { gain = 0; fadeTo(1, RESUME_FADE_MS); }
    applyVolume();
    paintButtons();
  });

  volumeEl.addEventListener('input', () => {
    prefs.volume = Number(volumeEl.value);
    if (prefs.muted && prefs.volume > 0) prefs.muted = false;
    applyVolume();
    paintButtons();
  });
  volumeEl.addEventListener('change', savePrefs);

  autoBtn.addEventListener('click', () => {
    prefs.autoplay = !prefs.autoplay;
    savePrefs();
    paintButtons();
    if (!prefs.autoplay) pause();
  });

  paintButtons();

  function forget(kind, id) {
    const prefix = `${kind}:${id}:`;
    for (const k of Object.keys(cache)) if (k.startsWith(prefix)) delete cache[k];
    saveCache();
    for (const k of [...pool.keys()]) if (k.startsWith(prefix)) pool.delete(k);
  }

  window.DingoPlayer = { cue, prefetch, prefetchSoon, pause, forget, stop: () => { clearTimeout(cueTimer); cueToken++; stopCurrent(); setText('Select a song to hear a preview', '', 'idle'); } };
})();
