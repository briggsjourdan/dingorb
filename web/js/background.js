(() => {
  const CLIPS = ['/video/bg1.mp4', '/video/bg2.mp4', '/video/bg3.mp4', '/video/bg4.mp4'];
  const STILLS = Array.from({ length: 10 }, (_, i) => `/img/wallpaper${i + 1}.png`);
  const MAX_CLIP_MS = 0;
  const FADE_MS = 1500;

  const bg = document.querySelector('.bg-wallpaper');
  if (!bg) return;
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const showStill = () => { bg.style.backgroundImage = `url('${pick(STILLS)}')`; };

  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = navigator.connection && navigator.connection.saveData;
  if (reduceMotion || saveData || CLIPS.length === 0) {
    showStill();
    return;
  }

  let queue = [];
  let lastSrc = null;
  const shuffle = arr => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const nextClip = () => {
    if (queue.length === 0) {
      queue = shuffle(CLIPS);
      if (queue.length > 1 && queue[0] === lastSrc) queue.push(queue.shift());
    }
    lastSrc = queue.shift();
    return lastSrc;
  };

  let [current, next] = bg.querySelectorAll('video');
  let swapping = false;
  let capTimer = null;
  let failures = 0;
  let started = false;
  let held = false;

  function prepare(el) {
    el.onerror = () => {
      failures++;
      if (failures >= CLIPS.length) {
        if (!started) showStill();
        return;
      }
      prepare(el);
    };
    el.oncanplay = () => { failures = 0; };
    el.src = nextClip();
    el.load();
  }

  function swap() {
    if (swapping) return;
    swapping = true;
    clearTimeout(capTimer);

    const incoming = next;
    const outgoing = current;

    const go = () => {
      incoming.currentTime = 0;
      incoming.play().catch(() => {});
      incoming.classList.add('active');
      outgoing.classList.remove('active');
      started = true;

      current = incoming;
      next = outgoing;
      watch(current);

      setTimeout(() => {
        outgoing.pause();
        prepare(outgoing);
        swapping = false;
      }, FADE_MS);
    };

    if (incoming.readyState >= 3) go();
    else incoming.addEventListener('canplay', go, { once: true });
  }

  function watch(el) {
    el.ontimeupdate = () => {
      if (el !== current || !el.duration) return;
      if (el.duration - el.currentTime <= FADE_MS / 1000) swap();
    };
    el.onended = () => { if (el === current) swap(); };
    if (MAX_CLIP_MS > 0) capTimer = setTimeout(swap, MAX_CLIP_MS);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(capTimer);
      current.pause();
    } else if (started && !held) {
      current.play().catch(() => {});
      if (MAX_CLIP_MS > 0) capTimer = setTimeout(swap, MAX_CLIP_MS);
    }
  });

  window.LedBackground = {
    pause() {
      held = true;
      clearTimeout(capTimer);
      current.pause();
    },
    resume() {
      held = false;
      if (!started || document.hidden) return;
      current.play().catch(() => {});
      if (MAX_CLIP_MS > 0) capTimer = setTimeout(swap, MAX_CLIP_MS);
    }
  };

  prepare(next);
  swap();
})();
