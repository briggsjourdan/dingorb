(() => {
  const parseYouTube = (url) => {
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^www\.|^m\./, '');
      let id = null;
      if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
      else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
        if (u.pathname === '/watch') id = u.searchParams.get('v');
        else {
          const m = u.pathname.match(/^\/(embed|shorts|live|v)\/([^/?#]+)/);
          if (m) id = m[2];
        }
      }
      if (!id || !/^[\w-]{6,20}$/.test(id)) return null;

      let start = 0;
      const t = u.searchParams.get('t') || u.searchParams.get('start');
      if (t) {
        if (/^\d+$/.test(t)) start = Number(t);
        else {
          const m = t.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
          if (m) start = (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
        }
      }
      return { id, start };
    } catch {
      return null;
    }
  };

  let overlay = null;
  let lastFocus = null;

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey, true);
    document.body.classList.remove('modal-open');
    if (window.LedBackground) window.LedBackground.resume();
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
  }

  function open(url, title = '', { returnFocus = false } = {}) {
    const video = parseYouTube(url);
    if (!video) {
      window.open(url, '_blank', 'noopener');
      return;
    }
    close();
    lastFocus = returnFocus ? document.activeElement : null;

    const params = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1', modestbranding: '1' });
    if (video.start) params.set('start', String(video.start));
    const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?${params}`;
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}${video.start ? `&t=${video.start}s` : ''}`;

    overlay = document.createElement('div');
    overlay.className = 'video-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title ? `Preview: ${title}` : 'Preview');
    overlay.innerHTML = `
      <div class="video-modal-window" tabindex="-1">
        <div class="video-modal-head">
          <span class="video-modal-title"></span>
          <a class="video-modal-yt" href="${watchUrl}" target="_blank" rel="noopener"><i class="fab fa-youtube"></i> Watch on YouTube</a>
          <button type="button" class="video-modal-close" aria-label="Close preview"><i class="fas fa-xmark"></i></button>
        </div>
        <div class="video-modal-frame">
          <iframe src="${src}" title="YouTube video player" allow="autoplay; encrypted-media; picture-in-picture; fullscreen; clipboard-write" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
        </div>
      </div>`;
    overlay.querySelector('.video-modal-title').textContent = title;

    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    overlay.querySelector('.video-modal-close').addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);

    if (window.LedBackground) window.LedBackground.pause();
    document.body.classList.add('modal-open');
    document.body.appendChild(overlay);
    overlay.querySelector('.video-modal-window').focus();
  }

  window.VideoModal = { open, close, parseYouTube };
})();
