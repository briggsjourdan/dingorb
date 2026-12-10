(() => {
  const RATINGS = ['Family Friendly', 'Supervision Recommended', 'Mature'];

  const RANKS = [
    ['rank_guitar', 'Guitar'], ['rank_bass', 'Bass'], ['rank_drum', 'Drums'],
    ['rank_keys', 'Keys'], ['rank_vocals', 'Vocals'],
    ['rank_pro_guitar', 'Pro Guitar'], ['rank_pro_bass', 'Pro Bass'], ['rank_pro_keys', 'Pro Keys']
  ];

  const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const driveLinks = (song) =>
    Array.isArray(song.drive_urls) ? song.drive_urls : (song.drive_url ? [song.drive_url] : []);

  let overlay = null;
  let keyHandler = null;

  function close() {
    if (overlay) overlay.remove();
    overlay = null;
    if (keyHandler) document.removeEventListener('keydown', keyHandler);
    document.body.classList.remove('editor-open');
  }

  function open(song, { onSaved, mode = 'edit', file = null } = {}) {
    close();
    const creating = mode === 'create';

    const text = (name, label, attrs = '') =>
      `<label class="ed-field"><span>${label}</span><input name="${name}" value="${esc(song[name])}" ${attrs}></label>`;
    const num = (name, label, min, max) =>
      `<label class="ed-field ed-num"><span>${label}</span><input type="number" name="${name}" min="${min}" max="${max}" step="1" value="${esc(song[name] ?? (name === 'year' ? '' : 0))}"></label>`;

    overlay = document.createElement('div');
    overlay.className = 'editor-overlay';
    overlay.innerHTML = `
      <form class="editor-panel" novalidate>
        <header class="ed-head">
          <h2>${creating ? 'Add a new song' : 'Edit song'}</h2>
          <label class="ed-status">
            <select name="status">
              <option value="published"${song.status !== 'draft' ? ' selected' : ''}>Published</option>
              <option value="draft"${song.status === 'draft' ? ' selected' : ''}>Draft (WIP)</option>
            </select>
          </label>
          <button type="button" class="ed-close" aria-label="Close">&times;</button>
        </header>

        <div class="ed-body">
          <div class="ed-import">
            <button type="button" class="ed-import-btn"><i class="fas fa-file-import"></i> Import .rbproj</button>
            <input type="file" class="ed-import-file" accept=".rbproj" hidden>
            <span class="ed-import-msg">Fills the song details and difficulties from a Magma project.</span>
          </div>

          <fieldset>
            <legend>Song</legend>
            <div class="ed-grid">
              ${text('title', 'Title', 'required')}
              ${text('artist', 'Artist', 'required')}
              ${text('album', 'Album')}
              ${text('genre', 'Genre')}
              ${num('year', 'Year', 0, 3000)}
              ${text('length', 'Length', 'placeholder="3:45"')}
              <label class="ed-field"><span>Rating</span>
                <select name="rating">
                  <option value="">Select a rating…</option>
                  ${[...RATINGS, ...(song.rating && !RATINGS.includes(song.rating) ? [song.rating] : [])]
                    .map(r => `<option value="${esc(r)}"${r === song.rating ? ' selected' : ''}>${esc(r)}</option>`).join('')}
                </select>
              </label>
              ${num('downloads', 'Downloads', 0, 100000000)}
            </div>
          </fieldset>

          <fieldset>
            <legend>Links</legend>
            <div class="ed-grid ed-grid-1">
              <label class="ed-field"><span>Drive download link(s) <small>one per line; with two, the first is 1x and the second 2x</small></span>
                <textarea name="drive_urls" rows="2" spellcheck="false">${esc(driveLinks(song).join('\n'))}</textarea>
              </label>
              ${text('cover_url', 'Album cover URL', 'type="url"')}
              ${text('preview_url', 'YouTube preview URL', 'type="url"')}
            </div>
          </fieldset>

          <fieldset>
            <legend>Difficulty <small>0 = no part, 1–6 = dots, 7 = devil</small></legend>
            <div class="ed-grid ed-grid-ranks">
              ${RANKS.map(([k, l]) => num(k, l, 0, 7)).join('')}
              ${num('vocal_parts', 'Vocal parts', 0, 3)}
            </div>
          </fieldset>

          <fieldset>
            <legend>Author notes</legend>
            <textarea name="notes" rows="3">${esc(song.notes)}</textarea>
          </fieldset>
        </div>

        <footer class="ed-foot">
          ${creating ? '<span class="ed-check"></span>' : '<label class="ed-check"><input type="checkbox" name="bumpDate"> Set "Last Updated" to today</label>'}
          <p class="ed-error" role="alert"></p>
          <button type="button" class="ed-cancel">Cancel</button>
          <button type="submit" class="ed-save">${creating ? 'Add song' : 'Save'}</button>
        </footer>
      </form>`;

    document.body.appendChild(overlay);
    document.body.classList.add('editor-open');

    const form = overlay.querySelector('form');
    const errorBox = overlay.querySelector('.ed-error');
    const saveBtn = overlay.querySelector('.ed-save');

    overlay.querySelector('.ed-close').addEventListener('click', close);
    overlay.querySelector('.ed-cancel').addEventListener('click', close);
    overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
    keyHandler = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', keyHandler);
    form.querySelector('[name="title"]').focus();

    const importBtn = overlay.querySelector('.ed-import-btn');
    const importFile = overlay.querySelector('.ed-import-file');
    const importMsg = overlay.querySelector('.ed-import-msg');

    async function importRbproj(f) {
      importMsg.classList.remove('ed-import-error');
      importMsg.textContent = `Reading ${f.name}…`;
      const data = new FormData();
      data.append('rbproj', f);
      try {
        const res = await fetch('/api/parse-rbproj', { method: 'POST', body: data });
        if (res.status === 401) { window.location.href = '/login/'; return; }
        const details = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(details.error || 'Could not read that file');

        let changed = 0;
        for (const [key, value] of Object.entries(details)) {
          const el = form.elements[key];
          if (!el) continue;
          if (String(el.value) !== String(value ?? '')) {
            el.value = value ?? '';
            el.classList.remove('ed-filled');
            void el.offsetWidth;
            el.classList.add('ed-filled');
            changed++;
          }
        }
        importMsg.textContent = changed
          ? `Filled ${changed} field${changed === 1 ? '' : 's'} from ${f.name}. Check them, then ${creating ? 'add the song' : 'Save'}.`
          : `${f.name} matches what's already here.`;
      } catch (err) {
        importMsg.classList.add('ed-import-error');
        importMsg.textContent = err.message;
      }
    }

    importBtn.addEventListener('click', () => importFile.click());
    importFile.addEventListener('change', () => {
      if (importFile.files[0]) importRbproj(importFile.files[0]);
      importFile.value = '';
    });
    if (file) importRbproj(file);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBox.textContent = '';

      if (creating) {
        const all = {};
        for (const el of form.querySelectorAll('input[name], select[name], textarea[name]')) {
          if (el.name === 'drive_urls') {
            all.drive_urls = el.value.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
          } else if (el.type === 'number') {
            all[el.name] = el.value === '' ? 0 : Number(el.value);
          } else if (el.type !== 'file') {
            all[el.name] = el.value.trim();
          }
        }
        return send('/api/songs', 'POST', all);
      }

      const changes = {};
      for (const el of form.querySelectorAll('input[name], select[name], textarea[name]')) {
        if (el.name === 'bumpDate') continue;
        if (el.name === 'drive_urls') {
          const after = el.value.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
          if (after.join('\n') !== driveLinks(song).join('\n')) changes.drive_urls = after;
          continue;
        }
        const before = song[el.name] ?? (el.type === 'number' ? 0 : '');
        const after = el.type === 'number' ? (el.value === '' ? 0 : Number(el.value)) : el.value.trim();
        const beforeNorm = el.name === 'status' ? (before || 'published') : before;
        if (String(after) !== String(beforeNorm)) changes[el.name] = after;
      }
      if (form.bumpDate.checked) changes.bumpDate = true;

      if (Object.keys(changes).length === 0) { close(); return; }
      return send(`/api/songs/${song._id}`, 'PATCH', changes);
    });

    async function send(url, method, body) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';
      try {
        const res = await fetch(url, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) { window.location.href = '/login/'; return; }
        if (!res.ok) throw new Error(data.error || 'Save failed');
        close();
        if (onSaved) onSaved(data);
      } catch (err) {
        errorBox.textContent = err.message;
        saveBtn.disabled = false;
        saveBtn.textContent = creating ? 'Add song' : 'Save';
      }
    }
  }

  window.SongEditor = { open, close };
})();
