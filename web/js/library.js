    const songList = document.getElementById('song-list');
    const metadataBox = document.getElementById('metadata');
    const coverImg = document.getElementById('cover');
    const fallbackSrc = '/img/albumcover.png';
    const sortSummary = document.getElementById('sort-summary');
    const sortLabel = document.getElementById('sort-label');
	let selectedSongId = null;

	const targetId = new URLSearchParams(window.location.search).get('id');
	if (targetId) {
	  setTimeout(() => {
		const targetCard = document.querySelector(`.song-card[data-id="${targetId}"]`);
		if (targetCard) {
		  targetCard.click();
		  targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
		}
	  }, 100);
	}

    const sortModes = [
      { label: 'NEWEST', sortFn: (a, b) => new Date(b.dateUpdated) - new Date(a.dateUpdated) },
      { label: 'TITLE (A–Z)', sortFn: (a, b) => a.title.localeCompare(b.title) },
      { label: 'ARTIST (A–Z)', sortFn: (a, b) => a.artist.localeCompare(b.artist) },
      { label: 'DIFFICULTY', sortFn: (a, b) => getBandSum(a) - getBandSum(b) },
      { label: 'LENGTH', sortFn: (a, b) => getSongSeconds(a.length) - getSongSeconds(b.length) },
      { label: 'POPULARITY', sortFn: (a, b) => b.downloads - a.downloads },
    ];

    let currentSortIndex = 0;
    let allSongs = [];

    const getBandSum = song => {
      const keys = [
        'rank_guitar', 'rank_bass', 'rank_drum', 'rank_vocals', 'rank_keys',
        'rank_pro_guitar', 'rank_pro_bass', 'rank_pro_drums', 'rank_pro_keys'
      ];
      return keys.reduce((sum, key) => sum + (song[key] || 0), 0);
    };

    const getSongSeconds = len => {
      if (!len) return 0;
      const [m, s] = len.split(':').map(n => parseInt(n, 10));
      return (m * 60) + s;
    };

    const difficultyDots = (level) => {
      if (level == null) return '<span class="no-part">NO PART</span>';
      if (level === 0) return '<span class="no-part">NO PART</span>';
      if (level === 7) {
        return '<span class="tier-icons">' +
          '<img src="/img/tier_devil_32.png" class="tier-icon">'.repeat(5) +
          '</span>';
      }
      const capped = Math.max(1, Math.min(level, 6));
      const filled = Math.max(0, capped - 1);
      const empty = 5 - filled;
      return '<span class="tier-icons">' +
        '<img src="/img/tier_dot_32.png" class="tier-icon">'.repeat(filled) +
        '<img src="/img/tier_circle_32.png" class="tier-icon">'.repeat(empty) +
        '</span>';
    };

    const fadeIn = (el) => {
      el.classList.remove('fade-in');
      void el.offsetWidth;
      el.classList.add('fade-in');
    };

    function renderSongPreview(song, card) {
      document.querySelectorAll('.song-card.selected').forEach(el => el.classList.remove('selected'));
      if (card) card.classList.add('selected');

      const newSrc = song.cover_url && song.cover_url.trim() !== '' ? song.cover_url : fallbackSrc;
      coverImg.classList.remove('fade-in');
      coverImg.style.opacity = '0';
      coverImg.onload = () => { coverImg.style.opacity = ''; fadeIn(coverImg); };
      coverImg.onerror = () => { if (coverImg.src.endsWith(fallbackSrc)) { coverImg.style.opacity = ''; } else { coverImg.src = fallbackSrc; } };
      coverImg.src = newSrc;
      if (coverImg.complete && coverImg.naturalWidth) coverImg.onload();
      coverImg.alt = song.cover_url ? `${song.title} album cover` : 'No album cover available';

      const difficultyBlock = `
        <div class="difficulty-grid">
          <div class="difficulty-col">
            <p><img src="/img/instruments/guitar.png" class="instr-icon"> ${difficultyDots(song.rank_guitar)}</p>
            <p><img src="/img/instruments/bass.png" class="instr-icon"> ${difficultyDots(song.rank_bass)}</p>
            <p><img src="/img/instruments/drums.png" class="instr-icon"> ${difficultyDots(song.rank_drum)}</p>
            <p><img src="/img/instruments/keys.png" class="instr-icon"> ${difficultyDots(song.rank_keys)}</p>
            <p><img src="/img/instruments/vocals.png" class="instr-icon"> ${difficultyDots(song.rank_vocals)}</p>
          </div>
          <div class="difficulty-col">
            <p><img src="/img/instruments/pro_guitar.png" class="instr-icon"> ${difficultyDots(song.rank_pro_guitar)}</p>
            <p><img src="/img/instruments/pro_bass.png" class="instr-icon"> ${difficultyDots(song.rank_pro_bass)}</p>
            <p><img src="/img/instruments/pro_drums.png" class="instr-icon"> ${difficultyDots(song.rank_drum)}</p>
            <p><img src="/img/instruments/pro_keys.png" class="instr-icon"> ${difficultyDots(song.rank_pro_keys)}</p>
			<p>
			  ${
				song.vocal_parts >= 2
				  ? `<img src="/img/instruments/${song.vocal_parts === 2 ? '2harmonies' : '3harmonies'}.png" class="instr-icon"> ${difficultyDots(song.rank_vocals)}`
				  : `<img src="/img/instruments/3harmonies.png" class="instr-icon"> <span class="no-part">NO PART</span>`
			  }
			</p>
          </div>
        </div>
      `;

		const previewLink = song.preview_url && song.preview_url.trim() !== ''
		  ? `
			<p>
			  <a href="${song.preview_url}" target="_blank" rel="noopener" style="display: inline-flex; align-items: center; gap: 8px; color: #c4302b; text-decoration: none;">
				<i class="fab fa-youtube" style="font-size: 1.2em;"></i> <b>Preview on YouTube</b>
			  </a>
			</p>
		  `
		  : '';

		const hoverNotes = song.notes && song.notes.trim() !== ''
		  ? `
			<hr style="border: 1px solid #444; margin: 0.5rem 0;">
			<p><strong>Author Notes:</strong> ${song.notes}</p>
		  `
		  : '';

		document.getElementById('hover-details').innerHTML = `
		  <div class="hover-text">
			<p><h2><u>Additional Information</u></h2></p>
			<p><strong>Album:</strong> ${song.album}</p>
			<p><strong>Genre:</strong> ${song.genre}</p>
			<p><strong>Rating:</strong> ${song.rating}</p>
			${previewLink}
			${hoverNotes}
		  </div>
		`;

		const isDraft = song.status === 'draft';
		const links = (Array.isArray(song.drive_urls) ? song.drive_urls : [song.drive_url]).filter(Boolean);
		const linkLabel = (i) => (links.length === 1 ? 'Download' : i < 2 ? `${i + 1}x` : `Link ${i + 1}`);
		const downloadButtons = links.map((url, i) => `
			<a href="${url}" target="_blank" rel="noopener" class="download-button" data-index="${i}">
			  <i class="fas fa-download"></i> ${linkLabel(i)}
			</a>`).join('');

		metadataBox.innerHTML = `
		  <div class="song-summary" style="display: flex; flex-wrap: wrap; align-items: center; gap: 12px;">
			<span><i class="fas fa-clock"></i> ${song.length || '?'}</span>
			<span id="dl-count"><i class="fas fa-download"></i> ${(song.downloads || 0)}</span>
			${isDraft
			  ? `<span class="draft-badge"><i class="fas fa-pen-ruler"></i> Draft (WIP)</span>`
			  : links.length
			    ? downloadButtons
			    : `<span class="draft-badge"><i class="fas fa-link-slash"></i> No download link</span>`}
		  </div>
		  ${difficultyBlock}
		  <div class="preview-foot">
			<p><strong>Last Updated:</strong> ${new Date(song.dateUpdated).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
			<button type="button" class="edit-song-btn admin-only" id="edit-song-btn"><i class="fas fa-pen"></i> Edit</button>
		  </div>
		`;

		metadataBox.querySelectorAll('.song-summary, .tier-icons, .no-part, .preview-foot').forEach(fadeIn);

		document.getElementById('edit-song-btn').addEventListener('click', () => {
		  SongEditor.open(song, {
			onSaved: (updated) => {
			  const i = allSongs.findIndex(s => s._id === updated._id);
			  if (i > -1) allSongs[i] = updated;
			  renderSongs();
			  const card = document.querySelector(`.song-card[data-id="${updated._id}"]`);
			  renderSongPreview(updated, card);
			}
		  });
		});

		const dlCounter = document.getElementById('dl-count');

		metadataBox.querySelectorAll('.download-button').forEach(downloadBtn => {
		  const i = Number(downloadBtn.dataset.index);
		  const url = links[i];
		  const doneLabel = links.length === 1 ? 'Downloaded!' : `${linkLabel(i)} Downloaded!`;

		  downloadBtn.addEventListener('click', (e) => {
			e.preventDefault();
			if (downloadBtn.dataset.busy) return;
			downloadBtn.dataset.busy = '1';

			downloadBtn.style.pointerEvents = 'none';
			downloadBtn.style.opacity = '0.6';
			downloadBtn.innerHTML = `<i class="fas fa-spinner fa-spin"></i> Downloading...`;

			const tempLink = document.createElement('a');
			tempLink.href = url;
			tempLink.setAttribute('download', '');
			document.body.appendChild(tempLink);
			tempLink.click();
			document.body.removeChild(tempLink);

			fetch('/api/increment-downloads', {
			  method: 'POST',
			  headers: { 'Content-Type': 'application/json' },
			  body: JSON.stringify({ id: song._id })
			}).then(() => {
			  const current = parseInt(dlCounter.textContent.replace(/\D/g, ''), 10);
			  dlCounter.innerHTML = `<i class="fas fa-download"></i> ${current + 1}`;
			}).catch(err => {
			  console.error('Failed to update download count', err);
			});

			setTimeout(() => {
			  downloadBtn.innerHTML = `<i class="fas fa-check-circle"></i> ${doneLabel}`;
			  downloadBtn.style.color = '#999';
			}, 8000);
		  });
		});
    }

	const BLIND_MAX_STAGGER = 20;
	let blindsPlayed = false;

	function renderSongs() {
	  const drafts = allSongs
		.filter(s => s.status === 'draft')
		.sort((a, b) => new Date(b.dateUpdated || 0) - new Date(a.dateUpdated || 0));
	  const published = allSongs
		.filter(s => s.status !== 'draft')
		.sort(sortModes[currentSortIndex].sortFn);
	  const sortedSongs = [...drafts, ...published];

	  songList.innerHTML = '';
	  sortLabel.textContent = sortModes[currentSortIndex].label;
	  sortSummary.innerHTML = `<i class="fas fa-sort"></i> VIEWING ALL ${published.length} SONGS, SORTED BY <span id="sort-label">${sortModes[currentSortIndex].label}</span>`;

	  const targetId = new URLSearchParams(window.location.search).get('id');
	  let targetCard = null;

	  sortedSongs.forEach((song, index) => {
		const card = document.createElement('div');
		card.className = 'song-card';
		card.dataset.id = song._id;
		if (song.status === 'draft') card.classList.add('draft');
		if (song.locked) card.classList.add('locked');

		if (!blindsPlayed) {
		  card.classList.add('blind-in');
		  card.style.setProperty('--i', Math.min(index, BLIND_MAX_STAGGER));
		  card.addEventListener('animationend', (e) => {
		    if (e.animationName === 'blind-in') card.classList.remove('blind-in');
		  });
		}

		card.innerHTML = `
		  <div class="song-header">
			<span class="title">${song.title}</span>
			<span class="artist">${song.artist}</span>
			${song.status === 'draft' ? '<span class="wip-badge">WIP</span>' : ''}
			<span class="year">${song.year || ''}</span>
		  </div>
		`;

		card.addEventListener('click', () => {
		  if (song.locked) return;
		  selectSong(song, card);
		});

		songList.appendChild(card);

		if (targetId === song._id) {
		  targetCard = card;
		}

		if (selectedSongId === song._id) {
		  card.classList.add('selected');
		  setTimeout(() => {
			card.scrollIntoView({ behavior: 'smooth', block: 'center' });
		  }, 50);
		}
	  });

	  if (sortedSongs.length) blindsPlayed = true;

	  if (targetCard) {
		setTimeout(() => {
		  targetCard.click();
		  targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
		}, 100);
	  }
	}

	function handleLongTitles() {
	  document.querySelectorAll('.song-header').forEach(header => {
		const titleEl = header.querySelector('.title');
		const artistEl = header.querySelector('.artist');

		if (titleEl.scrollWidth > titleEl.clientWidth) {
		  artistEl.style.display = 'none';
		} else {
		  artistEl.style.display = '';
		}
	  });
	}

    function selectSong(song, card) {
      selectedSongId = song._id;
      renderSongPreview(song, card);
      const url = new URL(window.location);
      url.searchParams.set('id', song._id);
      window.history.replaceState({}, '', url);
    }

    const KEY_FIRST_DELAY = 400;
    const KEY_REPEAT = 50;
    let heldKey = null;
    let holdTimer = null;
    let repeatTimer = null;

    const browsableCards = () => [...songList.querySelectorAll('.song-card:not(.draft)')];

    function step(dir) {
      const cards = browsableCards();
      if (!cards.length) return;
      const current = cards.findIndex(c => c.classList.contains('selected'));
      let next;
      if (current === -1) next = dir > 0 ? 0 : cards.length - 1;
      else next = Math.min(cards.length - 1, Math.max(0, current + dir));
      if (next === current) return;
      const card = cards[next];
      const song = allSongs.find(s => s._id === card.dataset.id);
      if (!song) return;
      selectSong(song, card);
      card.scrollIntoView({ block: 'nearest' });
    }

    function stopHold() {
      clearTimeout(holdTimer);
      clearInterval(repeatTimer);
      heldKey = null;
    }

    const typingSomewhere = (e) =>
      document.body.classList.contains('editor-open') ||
      e.target.closest('input, textarea, select, [contenteditable="true"]');

    document.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || typingSomewhere(e)) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (e.repeat || heldKey === e.key) return;
        stopHold();
        heldKey = e.key;
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        step(dir);
        holdTimer = setTimeout(() => {
          repeatTimer = setInterval(() => step(dir), KEY_REPEAT);
        }, KEY_FIRST_DELAY);
        return;
      }

      if (e.key === 'Enter' && !e.repeat) {
        if (e.target.closest('a, button')) return;
        const btn = metadataBox.querySelector('.download-button');
        if (!btn) return;
        e.preventDefault();
        btn.click();
      }
    });

    document.addEventListener('keyup', (e) => {
      if (e.key === heldKey) stopHold();
    });
    window.addEventListener('blur', stopHold);

    document.querySelector('.song-toolbar').addEventListener('click', () => {
      currentSortIndex = (currentSortIndex + 1) % sortModes.length;
      renderSongs();
    });

    fetch('/api/songs')
      .then(res => res.json())
      .then(data => {
        allSongs = data;
        renderSongs();
      });
