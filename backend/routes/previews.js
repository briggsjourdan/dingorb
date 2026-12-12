const express = require('express');
const { ObjectId } = require('mongodb');
const { requireAdmin, isAdmin } = require('../auth');

const API = process.env.DEEZER_API || 'https://api.deezer.com';
const CALL_GAP_MS = 130;
const LINK_FALLBACK_MS = 60 * 60 * 1000;
const LINK_MARGIN_MS = 5 * 60 * 1000;
const NONE_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;
const MATCH_OK = 0.85;
const MATCH_MAYBE = 0.6;
const BATCH_LIMIT = 10;

const trackCache = new Map();
const inflight = new Map();
let lastCall = 0;
let callChain = Promise.resolve();

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function deezerCall(pathname) {
  const run = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = lastCall + CALL_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
      const res = await fetch(API + pathname, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Deezer replied ${res.status}`);
      const data = await res.json();
      if (data && data.error) {
        if (data.error.code === 4 && attempt < 2) { await sleep(5000); continue; }
        const err = new Error(data.error.message || 'Deezer error');
        err.deezerCode = data.error.code;
        throw err;
      }
      return data;
    }
    throw new Error('Deezer is busy, try again shortly');
  };
  const next = callChain.then(run, run);
  callChain = next.catch(() => {});
  return next;
}

function linkExpiry(url) {
  const m = /exp=(\d{9,})/.exec(url || '');
  if (m) return Number(m[1]) * 1000 - LINK_MARGIN_MS;
  return Date.now() + LINK_FALLBACK_MS;
}

function shapeTrack(t) {
  return {
    id: t.id,
    title: t.title || '',
    artist: (t.artist && t.artist.name) || '',
    album: (t.album && t.album.title) || '',
    cover: (t.album && (t.album.cover_small || t.album.cover)) || '',
    link: t.link || `https://www.deezer.com/track/${t.id}`,
    preview: t.preview || ''
  };
}

async function trackInfo(id) {
  const key = String(id);
  const hit = trackCache.get(key);
  if (hit && hit.expires > Date.now()) return hit.data;
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    try {
      const data = shapeTrack(await deezerCall(`/track/${encodeURIComponent(key)}`));
      const expires = data.preview ? linkExpiry(data.preview) : Date.now() + LINK_FALLBACK_MS;
      trackCache.set(key, { data: { ...data, expires }, expires });
      if (trackCache.size > 2000) trackCache.delete(trackCache.keys().next().value);
      return { ...data, expires };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

const VERSION_WORDS = ['live', 'remix', 'karaoke', 'instrumental', 'cover', 'acoustic', 'demo', 'version', 'tribute', 'cappella', 'sped', 'slowed', 'reverb', 'mix', 'edit'];

function normalise(s) {
  return String(s || '')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function coreTitle(s) {
  return String(s || '')
    .replace(/\s*[([].*?[)\]]/g, '')
    .replace(/\s+-\s+.*$/, '')
    .replace(/\s+(feat|ft|featuring)\.?\s.*$/i, '');
}

function similarity(a, b) {
  const ta = normalise(a).split(' ').filter(Boolean);
  const tb = normalise(b).split(' ').filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  if (ta.join(' ') === tb.join(' ')) return 1;
  const pool = [...tb];
  let shared = 0;
  for (const w of ta) {
    const i = pool.indexOf(w);
    if (i !== -1) { shared++; pool.splice(i, 1); }
  }
  return (2 * shared) / (ta.length + tb.length);
}

function versionPenalty(wanted, found) {
  const w = new Set(normalise(wanted).split(' '));
  const f = normalise(found).split(' ');
  return f.some(word => VERSION_WORDS.includes(word) && !w.has(word)) ? 0.25 : 0;
}

function scoreCandidate(title, artist, t) {
  const titleSim = Math.max(similarity(coreTitle(title), coreTitle(t.title)), similarity(title, t.title));
  const dropThe = (s) => normalise(s).replace(/^the /, '');
  const artistSim = similarity(dropThe(artist), dropThe(t.artist && t.artist.name));
  const raw = 0.6 * titleSim + 0.4 * artistSim - versionPenalty(title, `${t.title} ${(t.album && t.album.title) || ''}`);
  return Math.max(0, Math.min(1, raw));
}

async function findMatch(title, artist) {
  const queries = [
    `artist:"${coreTitle(artist).replace(/"/g, '')}" track:"${coreTitle(title).replace(/"/g, '')}"`,
    `${artist} ${coreTitle(title)}`
  ];
  let best = null;
  for (const q of queries) {
    const res = await deezerCall(`/search?limit=15&q=${encodeURIComponent(q)}`);
    for (const t of (res && res.data) || []) {
      if (!t.preview) continue;
      const score = scoreCandidate(title, artist, t);
      if (!best || score > best.score) best = { track: shapeTrack(t), score };
    }
    if (best && best.score >= MATCH_OK) break;
  }
  if (!best || best.score < MATCH_MAYBE) {
    return { status: 'none', checkedAt: new Date(), score: best ? Math.round(best.score * 100) / 100 : 0 };
  }
  return {
    id: best.track.id,
    status: best.score >= MATCH_OK ? 'matched' : 'check',
    score: Math.round(best.score * 100) / 100,
    label: `${best.track.title} · ${best.track.artist}${best.track.album ? ` (${best.track.album})` : ''}`,
    link: best.track.link,
    checkedAt: new Date()
  };
}

function parseDeezerInput(raw) {
  const s = String(raw || '').trim();
  if (/^\d{1,15}$/.test(s)) return s;
  const m = /deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?track\/(\d{1,15})/i.exec(s);
  return m ? m[1] : null;
}

const PLAYABLE = ['matched', 'check', 'manual'];

module.exports = function (db) {
  const router = express.Router();
  const songs = db.collection('songs');
  const potentials = db.collection('potentials');

  const toId = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

  const noPreview = (res) => res.json({ preview: null });

  async function sendPreview(res, deezer) {
    if (!deezer || !deezer.id || !PLAYABLE.includes(deezer.status)) return noPreview(res);
    try {
      const t = await trackInfo(deezer.id);
      if (!t.preview) return noPreview(res);
      const maxAge = Math.max(0, Math.min(3600, Math.floor((t.expires - Date.now()) / 1000)));
      res.set('Cache-Control', `private, max-age=${maxAge}`);
      res.json({ title: t.title, artist: t.artist, preview: t.preview, link: t.link, expires: t.expires });
    } catch (err) {
      console.error('Preview lookup failed:', err.message);
      if (err.deezerCode === 800) return noPreview(res);
      res.status(502).json({ error: 'Preview unavailable right now' });
    }
  }

  router.get('/song/:id', async (req, res) => {
    const _id = toId(req.params.id);
    if (!_id) return res.status(400).json({ error: 'Invalid ID' });
    const song = await songs.findOne({ _id });
    if (!song || (song.status === 'draft' && !isAdmin(req))) return noPreview(res);
    sendPreview(res, song.deezer);
  });

  router.get('/potential/:id', async (req, res) => {
    const _id = toId(req.params.id);
    if (!_id) return res.status(400).json({ error: 'Invalid ID' });
    const p = await potentials.findOne({ _id });
    if (!p) return noPreview(res);
    let deezer = p.deezer;
    const stale = deezer && deezer.status === 'none' && (!deezer.checkedAt || Date.now() - new Date(deezer.checkedAt).getTime() > NONE_RECHECK_MS);
    if (!deezer || stale) {
      try {
        deezer = await findMatch(p.title, p.artist);
        await potentials.updateOne({ _id }, { $set: { deezer } });
      } catch (err) {
        console.error('Potential match failed:', err.message);
        return res.status(502).json({ error: 'Preview unavailable right now' });
      }
    }
    sendPreview(res, deezer);
  });

  router.get('/matches', requireAdmin, async (_req, res) => {
    const list = await songs.find({}).project({ title: 1, artist: 1, cover_url: 1, status: 1, deezer: 1 }).toArray();
    res.json(list.map(s => ({
      _id: s._id.toString(),
      title: s.title || '',
      artist: s.artist || '',
      cover_url: s.cover_url || '',
      draft: s.status === 'draft',
      deezer: s.deezer || null
    })));
  });

  router.post('/match', requireAdmin, async (req, res) => {
    const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, BATCH_LIMIT) : [];
    const results = [];
    for (const raw of ids) {
      const _id = toId(raw);
      if (!_id) continue;
      const song = await songs.findOne({ _id });
      if (!song) continue;
      if (song.deezer && ['manual', 'off'].includes(song.deezer.status) && !req.body.overrideManual) {
        results.push({ _id: raw, deezer: song.deezer });
        continue;
      }
      try {
        const deezer = await findMatch(song.title, song.artist);
        await songs.updateOne({ _id }, { $set: { deezer } });
        results.push({ _id: raw, deezer });
      } catch (err) {
        results.push({ _id: raw, error: err.message });
      }
    }
    res.json({ results });
  });

  async function setManual(collection, req, res) {
    const _id = toId(req.params.id);
    if (!_id) return res.status(400).json({ error: 'Invalid ID' });
    const doc = await collection.findOne({ _id });
    if (!doc) return res.status(404).json({ error: 'Not found' });
    const body = req.body || {};

    if (body.off === true) {
      const deezer = { status: 'off', checkedAt: new Date() };
      await collection.updateOne({ _id }, { $set: { deezer } });
      return res.json({ deezer });
    }
    if (body.link === null || body.link === '') {
      await collection.updateOne({ _id }, { $unset: { deezer: '' } });
      return res.json({ deezer: null });
    }
    const trackId = parseDeezerInput(body.link);
    if (!trackId) return res.status(400).json({ error: 'Paste a Deezer track link, like deezer.com/track/12345' });
    try {
      const t = await trackInfo(trackId);
      if (!t.preview) return res.status(400).json({ error: 'That track has no preview on Deezer' });
      const deezer = { id: t.id, status: 'manual', score: 1, label: `${t.title} · ${t.artist}${t.album ? ` (${t.album})` : ''}`, link: t.link, checkedAt: new Date() };
      await collection.updateOne({ _id }, { $set: { deezer } });
      res.json({ deezer });
    } catch (err) {
      if (err.deezerCode === 800) return res.status(400).json({ error: 'Deezer has no track with that link' });
      res.status(502).json({ error: 'Could not reach Deezer, try again' });
    }
  }

  router.put('/song/:id', requireAdmin, (req, res) => setManual(songs, req, res));
  router.put('/potential/:id', requireAdmin, (req, res) => setManual(potentials, req, res));

  return router;
};
