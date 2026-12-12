(() => {
  const songList = document.getElementById('song-list');
  const toolbar = document.getElementById('potentials-toolbar');
  const sortSummary = document.getElementById('sort-summary');
  const addBtn = document.getElementById('add-potential');
  const editBtn = document.getElementById('edit-potential');
  const welcome = document.getElementById('pot-welcome');
  const detail = document.getElementById('pot-detail');

  const LIST_MAX_HEIGHT = 782;
  const BLIND_MAX_STAGGER = 20;
  let blindsPlayed = false;
  let items = [];
  let selectedId = null;

  const byText = (key) => (a, b) => String(a[key] || '').localeCompare(String(b[key] || ''), undefined, { sensitivity: 'base' });
  const sortModes = [
    { label: 'MOST VOTES', fn: (a, b) => (b.votes - a.votes) || byText('title')(a, b) },
    { label: 'NEWEST', fn: (a, b) => new Date(b.dateAdded || 0) - new Date(a.dateAdded || 0) },
    { label: 'SONG NAME', fn: byText('title') },
    { label: 'ARTIST', fn: (a, b) => byText('artist')(a, b) || byText('title')(a, b) }
  ];
  let sortIndex = 0;

  const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function voterId() {
    const key = 'dingorb-voter';
    try {
      let id = localStorage.getItem(key);
      if (!id) {
        id = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''));
        localStorage.setItem(key, id);
      }
      return id;
    } catch {
      if (!window.__dingoVoter) {
        window.__dingoVoter = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      }
      return window.__dingoVoter;
    }
  }
  const VOTER = voterId();

  let toastTimer = null;
  function toast(message) {
    let el = document.querySelector('.vote-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'vote-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.remove(), 3200);
  }

  const triangle = '<svg viewBox="0 0 18 16" aria-hidden="true"><path d="M9 2 L16.5 14 H1.5 Z"/></svg>';

  function voteLabel(item) {
    return `${item.voted ? 'Remove your vote for' : 'Upvote'} ${item.title} (${item.votes} vote${item.votes === 1 ? '' : 's'})`;
  }

  function fitListToRows() {
    const cards = songList.querySelectorAll('.song-card');
    if (cards.length < 2) {
      songList.style.maxHeight = `${LIST_MAX_HEIGHT}px`;
      return;
    }
    const pitch = cards[1].offsetTop - cards[0].offsetTop;
    if (pitch <= 0) return;
    songList.style.maxHeight = `${Math.max(1, Math.floor(LIST_MAX_HEIGHT / pitch)) * pitch}px`;
  }
  window.addEventListener('resize', fitListToRows);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitListToRows);

  function render() {
    const mode = sortModes[sortIndex];
    const sorted = [...items].sort(mode.fn);
    sortSummary.innerHTML = `<i class="fas fa-sort"></i> VIEWING ALL ${sorted.length} POTENTIAL${sorted.length === 1 ? '' : 'S'}, SORTED BY <span id="sort-label">${mode.label}</span>`;
    songList.innerHTML = '';

    if (!sorted.length) {
      songList.innerHTML = '<div class="potentials-empty">Nothing on the list yet. Check back soon.</div>';
      return;
    }

    sorted.forEach((item, index) => {
      const card = document.createElement('div');
      card.className = 'song-card';
      card.dataset.id = item._id;
      if (!blindsPlayed) {
        card.classList.add('blind-in');
        card.style.setProperty('--i', Math.min(index, BLIND_MAX_STAGGER));
        card.addEventListener('animationend', (e) => {
          if (e.animationName === 'blind-in') card.classList.remove('blind-in');
        });
      }
      card.innerHTML = `
        <div class="song-header">
          <span class="title">${esc(item.title)}</span>
          <span class="artist">${esc(item.artist)}</span>
          ${voteButton(item)}
        </div>`;

      const btn = card.querySelector('.vote-btn');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        vote(item, btn);
      });
      card.addEventListener('click', () => select(item));
      if (item._id === selectedId) card.classList.add('selected');

      songList.appendChild(card);
      const titleEl = card.querySelector('.title');
      if (titleEl.scrollWidth > titleEl.clientWidth) card.querySelector('.artist').style.visibility = 'hidden';
    });

    if (sorted.length) blindsPlayed = true;
    fitListToRows();
  }

  function voteButton(item, big = false) {
    return `<button type="button" class="vote-btn${big ? ' big' : ''}${item.voted ? ' voted' : ''}" data-id="${esc(item._id)}" aria-pressed="${item.voted}" aria-label="${esc(voteLabel(item))}" title="${item.voted ? 'Remove your vote' : 'Upvote'}">
            ${triangle}<span class="vote-count">${item.votes}</span>${big ? `<span class="vote-word">${item.votes === 1 ? 'vote' : 'votes'}</span>` : ''}
          </button>`;
  }

  function paintVote(item) {
    document.querySelectorAll(`.vote-btn[data-id="${CSS.escape(item._id)}"]`).forEach(btn => {
      btn.classList.toggle('voted', item.voted);
      btn.setAttribute('aria-pressed', String(item.voted));
      btn.setAttribute('aria-label', voteLabel(item));
      btn.title = item.voted ? 'Remove your vote' : 'Upvote';
      btn.querySelector('.vote-count').textContent = item.votes;
      const word = btn.querySelector('.vote-word');
      if (word) word.textContent = item.votes === 1 ? 'vote' : 'votes';
    });
  }

  const fadeIn = (el) => {
    el.classList.remove('fade-in');
    void el.offsetWidth;
    el.classList.add('fade-in');
  };

  function renderPanel() {
    const item = items.find(x => x._id === selectedId);
    if (!item) {
      selectedId = null;
      welcome.hidden = false;
      detail.hidden = true;
      detail.innerHTML = '';
      editBtn.hidden = true;
      return;
    }
    const note = (item.notes || '').trim();
    welcome.hidden = true;
    detail.hidden = false;
    editBtn.hidden = false;

    detail.innerHTML = `
      <h2 class="pot-title"></h2>
      <p class="pot-artist"></p>
      ${note ? '<p class="pot-note-text"></p>' : ''}
      <div class="pot-vote-row">${voteButton(item, true)}</div>`;
    detail.querySelector('.pot-title').textContent = item.title;
    detail.querySelector('.pot-artist').textContent = item.year ? `${item.artist} · ${item.year}` : item.artist;
    if (note) detail.querySelector('.pot-note-text').textContent = note;
    detail.querySelector('.vote-btn').addEventListener('click', (e) => vote(item, e.currentTarget));
    fadeIn(detail);
  }

  const potVer = (item) => {
    const d = item && item.deezer;
    if (!d) return '';
    if (d.status === 'off') return 'off';
    const m = /track\/(\d+)/.exec(d.link || '');
    return m ? m[1] : d.status;
  };

  songList.addEventListener('mouseover', (e) => {
    const card = e.target.closest('.song-card');
    if (!card || !card.dataset.id || !window.DingoPlayer) return;
    DingoPlayer.prefetchSoon('potential', card.dataset.id, potVer(items.find(x => x._id === card.dataset.id)));
  });

  function select(item) {
    selectedId = item._id;
    if (window.DingoPlayer) DingoPlayer.cue('potential', item._id, { title: item.title, artist: item.artist, v: potVer(item) });
    songList.querySelectorAll('.song-card').forEach(c => c.classList.toggle('selected', c.dataset.id === item._id));
    renderPanel();
  }

  async function vote(item, btn) {
    if (btn.dataset.pending) return;
    btn.dataset.pending = '1';
    const before = { voted: item.voted, votes: item.votes };
    item.voted = !item.voted;
    item.votes = Math.max(0, item.votes + (item.voted ? 1 : -1));
    paintVote(item);
    if (item.voted) {
      btn.classList.remove('bump');
      void btn.offsetWidth;
      btn.classList.add('bump');
    }

    try {
      const res = await fetch(`/api/potentials/${encodeURIComponent(item._id)}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Voter': VOTER },
        body: JSON.stringify({ voter: VOTER })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Your vote didn\'t go through. Try again.');
      item.voted = data.voted;
      item.votes = data.votes;
      paintVote(item);
    } catch (err) {
      item.voted = before.voted;
      item.votes = before.votes;
      paintVote(item);
      toast(err.message);
    } finally {
      delete btn.dataset.pending;
    }
  }

  function load() {
    return fetch('/api/potentials', { headers: { 'X-Voter': VOTER } })
      .then(res => res.json())
      .then(data => {
        items = Array.isArray(data) ? data : [];
        render();
      })
      .catch(() => {
        songList.innerHTML = '<div class="potentials-empty">Couldn\'t load the list. Refresh to try again.</div>';
      });
  }

  const cycleSort = () => {
    sortIndex = (sortIndex + 1) % sortModes.length;
    render();
  };
  toolbar.addEventListener('click', cycleSort);
  toolbar.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      cycleSort();
    }
  });

  let overlay = null;
  const onKey = (e) => { if (e.key === 'Escape') closeEditor(); };
  function closeEditor() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('editor-open');
  }

  async function send(url, method, body) {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 401) {
      window.location.href = '/login/';
      throw new Error('Not logged in');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong');
    return data;
  }

  function deezerText(d) {
    if (!d) return 'auto-matched from the title and artist';
    if (d.status === 'off') return 'turned off';
    if (d.status === 'none') return 'no match found on Deezer';
    return `${d.status === 'manual' ? 'set by you' : 'auto-matched'}: ${d.label}`;
  }

  function openEditor(item) {
    closeEditor();
    const creating = !item;
    const p = item || { title: '', artist: '', year: '', notes: '' };

    overlay = document.createElement('div');
    overlay.className = 'editor-overlay';
    overlay.innerHTML = `
      <form class="editor-panel" novalidate style="width: min(560px, 100%);">
        <header class="ed-head">
          <h2>${creating ? 'Add a potential' : 'Edit potential'}</h2>
          <button type="button" class="ed-close" aria-label="Close">&times;</button>
        </header>
        <div class="ed-body">
          <fieldset>
            <legend>Song</legend>
            <div class="ed-grid">
              <label class="ed-field"><span>Title</span><input name="title" value="${esc(p.title)}" required></label>
              <label class="ed-field"><span>Artist</span><input name="artist" value="${esc(p.artist)}" required></label>
              <label class="ed-field ed-num"><span>Year</span><input type="number" name="year" min="0" max="3000" step="1" value="${p.year ? esc(p.year) : ''}"></label>
              ${creating ? '' : `<label class="ed-field"><span>Votes</span><input value="${esc(p.votes)}" disabled></label>`}
            </div>
          </fieldset>
          <fieldset>
            <legend>Dingo's note <small>shown to visitors under the artist</small></legend>
            <textarea name="notes" rows="4" placeholder="Might chart this once the stems are out. Requested by ...">${esc(p.notes)}</textarea>
          </fieldset>
          ${creating ? '' : `<fieldset>
            <legend>Preview <small>${esc(deezerText(p.deezer))}</small></legend>
            <div class="ed-grid pot-preview-grid">
              <label class="ed-field"><span>Deezer track link (leave blank to keep)</span><input name="deezer" placeholder="https://www.deezer.com/track/..."></label>
              <label class="ed-field"><span>Preview</span>
                <select name="deezerMode">
                  <option value="keep">Keep as is</option>
                  <option value="auto">Auto-match again</option>
                  <option value="off"${p.deezer && p.deezer.status === 'off' ? ' selected' : ''}>Off</option>
                </select>
              </label>
            </div>
          </fieldset>`}
        </div>
        <footer class="ed-foot">
          ${creating ? '<span class="ed-check"></span>' : '<button type="button" class="ed-danger">Delete</button><button type="button" class="ed-start" title="Move this song to the Library as a draft">Start charting</button>'}
          <p class="ed-error" role="alert"></p>
          <button type="button" class="ed-cancel">Cancel</button>
          <button type="submit" class="ed-save">${creating ? 'Add' : 'Save'}</button>
        </footer>
      </form>`;
    document.body.appendChild(overlay);
    document.body.classList.add('editor-open');
    document.addEventListener('keydown', onKey);

    const form = overlay.querySelector('form');
    const errorBox = overlay.querySelector('.ed-error');
    overlay.querySelector('.ed-close').addEventListener('click', closeEditor);
    overlay.querySelector('.ed-cancel').addEventListener('click', closeEditor);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) closeEditor(); });
    form.elements.title.focus();

    const values = () => ({
      title: form.elements.title.value.trim(),
      artist: form.elements.artist.value.trim(),
      year: form.elements.year.value === '' ? 0 : Number(form.elements.year.value),
      notes: form.elements.notes.value.trim()
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBox.textContent = '';
      try {
        if (creating) {
          const added = await send('/api/potentials', 'POST', values());
          items.push(added);
          selectedId = added._id;
        } else {
          const renamed = values().title !== p.title || values().artist !== p.artist;
          const saved = await send(`/api/potentials/${encodeURIComponent(p._id)}`, 'PATCH', values());
          if (renamed && p.deezer && !['manual', 'off'].includes(p.deezer.status)) p.deezer = null;
          Object.assign(p, { title: saved.title, artist: saved.artist, year: saved.year || 0, notes: saved.notes || '' });
          const link = form.elements.deezer.value.trim();
          const mode = form.elements.deezerMode.value;
          const wasOff = p.deezer && p.deezer.status === 'off';
          let preview = null;
          if (link) preview = { link };
          else if (mode === 'auto') preview = { link: null };
          else if (mode === 'off' && !wasOff) preview = { off: true };
          if (preview) {
            const r = await send(`/api/preview/potential/${encodeURIComponent(p._id)}`, 'PUT', preview);
            p.deezer = r.deezer;
          }
          if (window.DingoPlayer) {
            DingoPlayer.forget('potential', p._id);
            if (selectedId === p._id) { DingoPlayer.stop(); DingoPlayer.cue('potential', p._id, { title: p.title, artist: p.artist, v: potVer(p) }); }
          }
        }
        closeEditor();
        render();
        renderPanel();
      } catch (err) {
        errorBox.textContent = err.message;
      }
    });

    if (creating) return;

    const confirmTwice = (btn, label, action) => {
      btn.addEventListener('click', async () => {
        if (!btn.dataset.armed) {
          btn.dataset.armed = '1';
          btn.textContent = label;
          setTimeout(() => {
            if (btn.isConnected && btn.dataset.armed) {
              delete btn.dataset.armed;
              btn.textContent = btn.dataset.original;
            }
          }, 4000);
          return;
        }
        errorBox.textContent = '';
        try {
          await action();
        } catch (err) {
          errorBox.textContent = err.message;
        }
      });
    };

    const delBtn = overlay.querySelector('.ed-danger');
    delBtn.dataset.original = delBtn.textContent;
    confirmTwice(delBtn, 'Click again to delete', async () => {
      await send(`/api/potentials/${encodeURIComponent(p._id)}`, 'DELETE');
      items = items.filter(x => x._id !== p._id);
      closeEditor();
      render();
      renderPanel();
    });

    const startBtn = overlay.querySelector('.ed-start');
    startBtn.dataset.original = startBtn.textContent;
    confirmTwice(startBtn, 'Click again to move to Library', async () => {
      const { songId } = await send(`/api/potentials/${encodeURIComponent(p._id)}/start`, 'POST');
      window.location.href = `/?id=${encodeURIComponent(songId)}`;
    });
  }

  addBtn.addEventListener('click', () => openEditor(null));
  editBtn.addEventListener('click', () => {
    const item = items.find(x => x._id === selectedId);
    if (item) openEditor(item);
  });

  load();
})();
