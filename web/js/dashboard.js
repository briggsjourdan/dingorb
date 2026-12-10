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

document.querySelectorAll('.pill').forEach(pill => {
  pill.addEventListener('click', () => {
    const view = pill.dataset.view;
    document.querySelectorAll('.pill').forEach(p => {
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
