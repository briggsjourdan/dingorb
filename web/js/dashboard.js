const adminFetch = (url, options) =>
  fetch(url, options).then(res => {
    if (res.status === 401) {
      window.location.href = '/login/';
      throw new Error('Not logged in');
    }
    return res;
  });

const getJSON = (url) => adminFetch(url).then(res => res.json());

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FALLBACK_COVER = '/img/albumcover.png';
const coverImg = (url, alt) =>
  `<img src="${esc(url || FALLBACK_COVER)}" alt="${esc(alt)} cover" onerror="this.src='${FALLBACK_COVER}'">`;

const BAR = '#27b863';
const BAR_HOVER = '#3fd47f';
const GRID = '#2a2a2a';
const TICK = '#9a9a9a';

function baseChartOptions() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 400 },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: '#111',
        borderColor: '#444',
        borderWidth: 1,
        titleColor: '#fff',
        bodyColor: '#ddd',
        padding: 10,
        displayColors: false,
        titleFont: { family: 'Montserrat', weight: '700' },
        bodyFont: { family: 'Montserrat' }
      }
    },
    scales: {
      x: { grid: { color: GRID }, border: { display: false }, ticks: { color: TICK, font: { family: 'Montserrat', size: 11 } } },
      y: { grid: { color: GRID }, border: { display: false }, ticks: { color: TICK, font: { family: 'Montserrat', size: 11 } } }
    }
  };
}

const charts = {};
function drawChart(key, canvasId, config) {
  if (!window.Chart) return;
  if (charts[key]) charts[key].destroy();
  charts[key] = new Chart(document.getElementById(canvasId), config);
}

const shorten = (s, n = 22) => (s && s.length > n ? s.slice(0, n - 1) + '…' : s || '');

function loadSummary() {
  getJSON('/api/stats/summary')
    .then(data => {
      document.getElementById('total-downloads').textContent = data.totalDownloads.toLocaleString('en-AU');
      document.getElementById('avg-downloads').textContent = data.avgDownloads.toLocaleString('en-AU');
      document.getElementById('today-downloads').textContent = data.todaysDownloads.toLocaleString('en-AU');
      document.getElementById('month-downloads').textContent = data.monthlyDownloads.toLocaleString('en-AU');
    })
    .catch(err => console.error('Summary stats error:', err));
}

function loadTopDownloads() {
  getJSON('/api/stats/top-downloads')
    .then(songs => {
      document.getElementById('top-downloads').innerHTML = songs.map((song, i) => `
        <li>
          <span class="rank">${i + 1}</span>
          <div class="song-entry">
            ${coverImg(song.cover_url, song.title)}
            <div class="song-text">
              <div class="title">${esc(song.title)}</div>
              <div class="artist">${esc(song.artist)}</div>
            </div>
          </div>
          <div class="download-count"><i class="fas fa-download"></i> ${(song.downloads || 0).toLocaleString('en-AU')}</div>
        </li>`).join('') || '<li class="empty">No songs yet.</li>';

      const top = songs.slice(0, 10);
      const opts = baseChartOptions();
      opts.indexAxis = 'y';
      opts.scales.y.grid.display = false;
      opts.scales.x.beginAtZero = true;
      opts.plugins.tooltip.callbacks = {
        title: (items) => top[items[0].dataIndex].title,
        label: (item) => `${top[item.dataIndex].artist}: ${item.raw.toLocaleString('en-AU')} downloads`
      };
      drawChart('downloads', 'downloads-chart', {
        type: 'bar',
        data: {
          labels: top.map(s => shorten(s.title)),
          datasets: [{
            data: top.map(s => s.downloads || 0),
            backgroundColor: BAR,
            hoverBackgroundColor: BAR_HOVER,
            borderRadius: 4,
            borderSkipped: 'start',
            barPercentage: 0.7,
            categoryPercentage: 0.9
          }]
        },
        options: opts
      });
    })
    .catch(err => console.error('Top downloads error:', err));
}

let months = [];
let monthIndex = 0;

const monthName = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-AU', { month: 'long', year: 'numeric' });
};

function currentMonthKey() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  return `${parts.find(p => p.type === 'year').value}-${parts.find(p => p.type === 'month').value}`;
}

function loadMonths() {
  return getJSON('/api/stats/months')
    .then(list => {
      months = list.length ? list : [currentMonthKey()];
      monthIndex = 0;
      showMonth();
    })
    .catch(err => console.error('Months error:', err));
}

function showMonth() {
  const ym = months[monthIndex];
  document.getElementById('month-label').textContent = monthName(ym);
  document.getElementById('month-prev').disabled = monthIndex >= months.length - 1;
  document.getElementById('month-next').disabled = monthIndex <= 0;
  document.getElementById('daily-title').textContent = `Downloads per day, ${monthName(ym)}`;

  getJSON(`/api/stats/daily?month=${ym}`)
    .then(days => {
      document.getElementById('top-daily').innerHTML = [...days].reverse().map(d => `
        <li>
          <div class="song-entry">
            ${coverImg(d.cover_url, d.title)}
            <div class="song-text">
              <div class="title">${esc(d.title)}</div>
              <div class="artist">${esc(d.artist)}</div>
            </div>
          </div>
          <div class="download-count">${new Date(d.date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</div>
        </li>`).join('') || '<li class="empty">No downloads this month.</li>';

      const [y, m] = ym.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const byDay = Object.fromEntries(days.map(d => [Number(d.date.slice(8)), d]));
      const labels = Array.from({ length: daysInMonth }, (_, i) => String(i + 1));
      const totals = labels.map((_, i) => (byDay[i + 1] ? byDay[i + 1].total : 0));

      const opts = baseChartOptions();
      opts.scales.x.grid.display = false;
      opts.scales.y.beginAtZero = true;
      opts.scales.y.ticks.precision = 0;
      opts.plugins.tooltip.callbacks = {
        title: (items) => new Date(y, m - 1, Number(items[0].label)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
        label: (item) => `${item.raw} download${item.raw === 1 ? '' : 's'}`,
        afterLabel: (item) => {
          const d = byDay[item.dataIndex + 1];
          return d ? `Top: ${d.title} (${d.topCount})` : '';
        }
      };
      drawChart('daily', 'daily-chart', {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            data: totals,
            backgroundColor: BAR,
            hoverBackgroundColor: BAR_HOVER,
            borderRadius: 4,
            borderSkipped: 'start',
            barPercentage: 0.8,
            categoryPercentage: 0.9
          }]
        },
        options: opts
      });
    })
    .catch(err => console.error('Daily stats error:', err));
}

function loadDrafts() {
  fetch('/api/songs')
    .then(res => res.json())
    .then(songs => {
      const drafts = songs.filter(s => s.status === 'draft');
      const list = document.getElementById('drafts-list');
      list.innerHTML = drafts.map(s => `
        <li>
          <div class="song-entry">
            ${coverImg(s.cover_url, s.title)}
            <div class="song-text">
              <div class="title">${esc(s.title)}</div>
              <div class="artist">${esc(s.artist)}</div>
            </div>
          </div>
          <a class="draft-link" href="/?id=${encodeURIComponent(s._id)}" title="Open in the library">View</a>
          <button type="button" class="draft-edit" data-id="${esc(s._id)}"><i class="fas fa-pen"></i> Edit</button>
        </li>`).join('') || '<li class="empty">No drafts. Set Status to "Draft (WIP)" when adding a song to create one.</li>';

      list.querySelectorAll('.draft-edit').forEach(btn => {
        btn.addEventListener('click', () => {
          const song = drafts.find(s => s._id === btn.dataset.id);
          SongEditor.open(song, { onSaved: refreshAll });
        });
      });
    })
    .catch(err => console.error('Drafts error:', err));
}

function refreshAll() {
  loadSummary();
  loadTopDownloads();
  showMonth();
  loadDrafts();
}

document.querySelectorAll('.stats-panel .pill').forEach(pill => {
  pill.addEventListener('click', () => {
    const view = pill.dataset.view;
    document.querySelectorAll('.stats-panel .pill').forEach(p => {
      const on = p === pill;
      p.classList.toggle('active', on);
      p.setAttribute('aria-selected', on);
    });
    document.getElementById('view-downloads').hidden = view !== 'downloads';
    document.getElementById('view-daily').hidden = view !== 'daily';
    document.getElementById('month-nav').hidden = view !== 'daily';
    Object.values(charts).forEach(c => c.resize());
  });
});

document.getElementById('month-prev').addEventListener('click', () => {
  if (monthIndex < months.length - 1) { monthIndex++; showMonth(); }
});
document.getElementById('month-next').addEventListener('click', () => {
  if (monthIndex > 0) { monthIndex--; showMonth(); }
});

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('admin-panel').style.display = 'block';
  loadSummary();
  loadTopDownloads();
  loadMonths();
  loadDrafts();
  loadPreviews();
});

const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('rbproj');

const addSong = (file) => SongEditor.open({}, { mode: 'create', file, onSaved: refreshAll });

document.getElementById('add-manual').addEventListener('click', () => addSong(null));

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) addSong(fileInput.files[0]);
  fileInput.value = '';
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('dragging');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('dragging');
  const file = e.dataTransfer.files[0];
  if (file) addSong(file);
});

const pv = {
  songs: [],
  filter: 'attention',
  busy: false,
  audio: null,
  playingId: null,
  list: document.getElementById('pv-list'),
  summary: document.getElementById('pv-summary'),
  progress: document.getElementById('pv-progress'),
  matchBtn: document.getElementById('pv-match'),
  recheckBtn: document.getElementById('pv-recheck')
};

const PV_STATUS = {
  matched: { label: 'Matched', cls: 'ok' },
  manual: { label: 'Set by you', cls: 'ok' },
  check: { label: 'Check this', cls: 'warn' },
  none: { label: 'No match', cls: 'bad' },
  off: { label: 'Off', cls: 'muted' },
  unchecked: { label: 'Not checked', cls: 'muted' }
};
const pvStatus = (s) => (s.deezer && s.deezer.status) || 'unchecked';

function pvVisible(s) {
  const st = pvStatus(s);
  if (pv.filter === 'attention') return ['check', 'none', 'unchecked'].includes(st);
  if (pv.filter === 'matched') return ['matched', 'manual'].includes(st);
  if (pv.filter === 'off') return st === 'off';
  return true;
}

function pvSummary() {
  const count = (list) => pv.songs.filter(s => list.includes(pvStatus(s))).length;
  const ok = count(['matched', 'manual']);
  pv.summary.innerHTML = `<strong>${ok}</strong> of ${pv.songs.length} songs have a preview · ` +
    `${count(['check'])} to check · ${count(['none'])} with no match · ${count(['unchecked'])} not checked · ${count(['off'])} off`;
  document.querySelector('.pv-filters [data-filter="attention"]').textContent = `Needs attention (${count(['check', 'none', 'unchecked'])})`;
}

function pvRender() {
  pvSummary();
  const rows = pv.songs.filter(pvVisible).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  pv.list.innerHTML = rows.map(s => {
    const st = pvStatus(s);
    const meta = PV_STATUS[st];
    const d = s.deezer || {};
    const score = ['matched', 'check'].includes(st) && d.score ? ` ${Math.round(d.score * 100)}%` : '';
    const found = d.label ? `<a class="pv-found" href="${esc(d.link || '#')}" target="_blank" rel="noopener">${esc(d.label)}</a>` : '';
    const search = `https://www.deezer.com/search/${encodeURIComponent(`${s.artist} ${s.title}`)}`;
    const canPlay = ['matched', 'manual', 'check'].includes(st);
    return `
      <li data-id="${esc(s._id)}">
        <div class="song-entry">
          ${coverImg(s.cover_url, s.title)}
          <div class="song-text">
            <div class="title">${esc(s.title)}${s.draft ? ' <span class="pv-draft">WIP</span>' : ''}</div>
            <div class="artist">${esc(s.artist)}</div>
          </div>
        </div>
        <div class="pv-match">
          <span class="pv-chip ${meta.cls}">${meta.label}${score}</span>
          ${found}
        </div>
        <div class="pv-tools">
          <button type="button" class="pv-icon pv-listen" title="Listen" ${canPlay ? '' : 'disabled'}><i class="fas ${pv.playingId === s._id ? 'fa-stop' : 'fa-play'}"></i></button>
          <a class="pv-icon" href="${esc(search)}" target="_blank" rel="noopener" title="Search Deezer"><i class="fas fa-magnifying-glass"></i></a>
          <input type="text" class="pv-link" placeholder="Paste Deezer track link" aria-label="Deezer track link for ${esc(s.title)}">
          <button type="button" class="pv-btn small pv-save">Save</button>
          ${st === 'check' ? '<button type="button" class="pv-btn small pv-accept" title="Keep this match">Looks right</button>' : ''}
          ${st === 'off'
            ? '<button type="button" class="pv-btn small pv-clear" title="Turn previews back on">Turn on</button>'
            : '<button type="button" class="pv-btn small pv-off" title="Never play a preview for this song">Off</button>'}
        </div>
      </li>`;
  }).join('') || '<li class="empty">Nothing here.</li>';
}

function loadPreviews() {
  getJSON('/api/preview/matches')
    .then(list => { pv.songs = list; pvRender(); })
    .catch(err => { pv.summary.textContent = 'Could not load previews.'; console.error(err); });
}

function pvUpdate(id, deezer) {
  const s = pv.songs.find(x => x._id === id);
  if (s) s.deezer = deezer;
}

async function pvRun(ids, overrideManual) {
  if (pv.busy || !ids.length) return;
  pv.busy = true;
  pv.matchBtn.disabled = pv.recheckBtn.disabled = true;
  pv.progress.hidden = false;
  const bar = pv.progress.querySelector('span');
  let done = 0;
  let failed = 0;
  try {
    for (let i = 0; i < ids.length; i += 8) {
      const batch = ids.slice(i, i + 8);
      const res = await adminFetch('/api/preview/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: batch, overrideManual })
      });
      const { results } = await res.json();
      for (const r of results || []) {
        if (r.error) failed++;
        else pvUpdate(r._id, r.deezer);
      }
      done += batch.length;
      bar.style.width = `${Math.round((done / ids.length) * 100)}%`;
      pvRender();
      pv.summary.insertAdjacentText('beforeend', ` · matching ${done} of ${ids.length}`);
    }
  } catch (err) {
    console.error(err);
    failed = -1;
  } finally {
    pv.busy = false;
    pv.matchBtn.disabled = pv.recheckBtn.disabled = false;
    setTimeout(() => { pv.progress.hidden = true; bar.style.width = '0'; }, 600);
    pvRender();
    if (failed) pv.summary.insertAdjacentText('beforeend', failed < 0 ? ' · Stopped: could not reach the server.' : ` · ${failed} couldn't be checked (Deezer busy), run it again.`);
  }
}

pv.matchBtn.addEventListener('click', () => {
  pvRun(pv.songs.filter(s => pvStatus(s) === 'unchecked').map(s => s._id), false);
});

let recheckArmed = null;
pv.recheckBtn.addEventListener('click', () => {
  if (!recheckArmed) {
    pv.recheckBtn.innerHTML = '<i class="fas fa-rotate"></i> Click again to re-check';
    recheckArmed = setTimeout(() => { recheckArmed = null; pv.recheckBtn.innerHTML = '<i class="fas fa-rotate"></i> Re-check all'; }, 4000);
    return;
  }
  clearTimeout(recheckArmed);
  recheckArmed = null;
  pv.recheckBtn.innerHTML = '<i class="fas fa-rotate"></i> Re-check all';
  pvRun(pv.songs.filter(s => !['manual', 'off'].includes(pvStatus(s))).map(s => s._id), false);
});

document.querySelectorAll('.pv-filters .pill').forEach(pill => {
  pill.addEventListener('click', () => {
    pv.filter = pill.dataset.filter;
    document.querySelectorAll('.pv-filters .pill').forEach(p => p.classList.toggle('active', p === pill));
    pvRender();
  });
});

function pvStop() {
  if (pv.audio) { pv.audio.pause(); pv.audio = null; }
  pv.playingId = null;
}

async function pvSet(id, body, li) {
  const res = await adminFetch(`/api/preview/song/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) {
    const input = li.querySelector('.pv-link');
    input.value = '';
    input.placeholder = data.error || 'Could not save';
    input.classList.add('error');
    return;
  }
  pvUpdate(id, data.deezer);
  pvRender();
}

pv.list.addEventListener('click', async (e) => {
  const li = e.target.closest('li[data-id]');
  if (!li) return;
  const id = li.dataset.id;
  const s = pv.songs.find(x => x._id === id);

  if (e.target.closest('.pv-listen')) {
    if (pv.playingId === id) { pvStop(); pvRender(); return; }
    pvStop();
    try {
      const res = await fetch(`/api/preview/song/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok || !data.preview) throw new Error('No preview');
      pv.audio = new Audio(data.preview);
      pv.audio.volume = 0.2;
      pv.audio.onended = () => { pvStop(); pvRender(); };
      pv.playingId = id;
      pv.audio.play().catch(() => {});
    } catch (_) {
      pvStop();
    }
    pvRender();
    return;
  }
  if (e.target.closest('.pv-save')) {
    const value = li.querySelector('.pv-link').value.trim();
    if (!value) return;
    pvSet(id, { link: value }, li);
    return;
  }
  if (e.target.closest('.pv-accept') && s && s.deezer && s.deezer.link) {
    pvSet(id, { link: s.deezer.link }, li);
    return;
  }
  if (e.target.closest('.pv-off')) { if (pv.playingId === id) pvStop(); pvSet(id, { off: true }, li); return; }
  if (e.target.closest('.pv-clear')) { pvSet(id, { link: null }, li); }
});

pv.list.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.classList.contains('pv-link')) {
    e.target.closest('li').querySelector('.pv-save').click();
  }
});
pv.list.addEventListener('input', (e) => {
  if (e.target.classList.contains('pv-link')) e.target.classList.remove('error');
});
