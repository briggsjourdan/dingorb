const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { ObjectId } = require('mongodb');
const { parseRbproj } = require('../utils/rbproj');
const { requireAdmin, isAdmin } = require('../auth');

const upload = multer({
  dest: path.join(__dirname, '..', 'uploads'),
  limits: { fileSize: 2 * 1024 * 1024 }
});

const PUBLISHED = { status: { $ne: 'draft' } };

const draftPlaceholder = (song) => ({
  _id: song._id.toString(),
  title: song.title,
  artist: song.artist,
  year: song.year,
  status: 'draft',
  locked: true
});

const TEXT_FIELDS = ['title', 'artist', 'album', 'genre', 'length', 'rating', 'notes'];
const URL_FIELDS = ['cover_url', 'preview_url'];
const MAX_DRIVE_URLS = 10;
const RANK_FIELDS = [
  'rank_guitar', 'rank_bass', 'rank_drum', 'rank_vocals', 'rank_keys',
  'rank_pro_guitar', 'rank_pro_bass', 'rank_pro_keys'
];

function cleanField(key, raw) {
  if (TEXT_FIELDS.includes(key)) {
    const v = String(raw ?? '').trim();
    if (v.length > 2000) return { error: `${key} is too long` };
    return { value: v };
  }
  if (key === 'drive_urls') {
    const list = (Array.isArray(raw) ? raw : String(raw ?? '').split(/\r?\n/))
      .map(v => String(v).trim())
      .filter(Boolean);
    if (list.length > MAX_DRIVE_URLS) return { error: `At most ${MAX_DRIVE_URLS} download links` };
    if (list.some(v => !/^https?:\/\//i.test(v))) return { error: 'Download links must start with http:// or https://' };
    return { value: list };
  }
  if (URL_FIELDS.includes(key)) {
    const v = String(raw ?? '').trim();
    if (v && !/^https?:\/\//i.test(v)) return { error: `${key} must start with http:// or https://` };
    return { value: v };
  }
  const int = (min, max) => {
    if (raw === '' || raw === null || raw === undefined) return { value: 0 };
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) return { error: `${key} must be a whole number from ${min} to ${max}` };
    return { value: n };
  };
  if (RANK_FIELDS.includes(key)) return int(0, 7);
  if (key === 'vocal_parts') return int(0, 3);
  if (key === 'year') return int(0, 3000);
  if (key === 'downloads') return int(0, 100000000);
  if (key === 'status') {
    return raw === 'draft' || raw === 'published' ? { value: raw } : { error: 'status must be draft or published' };
  }
  return { error: `${key} can't be edited` };
}

const EDITABLE = [...TEXT_FIELDS, ...URL_FIELDS, 'drive_urls', ...RANK_FIELDS, 'vocal_parts', 'year', 'downloads', 'status'];

module.exports = (db) => {
  const router = express.Router();
  const songs = db.collection('songs');

  router.get('/songs', async (req, res) => {
    try {
      const admin = isAdmin(req);
      const rawSongs = await songs.find({}).toArray();
      const out = rawSongs.map(song => {
        if (song.status === 'draft' && !admin) return draftPlaceholder(song);
        return { ...song, _id: song._id.toString(), status: song.status || 'published' };
      });
      res.json(out);
    } catch (err) {
      console.error('Error fetching songs:', err);
      res.status(500).json({ error: 'Failed to fetch songs' });
    }
  });

  router.post('/increment-downloads', async (req, res) => {
    const { id } = req.body;
    if (!id || !ObjectId.isValid(id)) return res.status(400).json({ error: 'Missing song ID' });

    try {
      const result = await songs.updateOne(
        { _id: new ObjectId(id), ...PUBLISHED },
        { $inc: { downloads: 1 } }
      );
      if (result.matchedCount === 0) return res.status(404).json({ error: 'Song not found' });

      await db.collection('downloads-log').insertOne({
        songId: new ObjectId(id),
        timestamp: new Date(),
        ip: req.ip
      });

      res.status(200).json({ success: true });
    } catch (err) {
      console.error('Failed to increment downloads:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  router.post('/parse-rbproj', requireAdmin, upload.single('rbproj'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No .rbproj file received' });
    try {
      const text = fs.readFileSync(req.file.path, 'utf-8');
      const details = parseRbproj(text);
      if (!details.title && !details.artist) {
        return res.status(400).json({ error: "That doesn't look like a Magma .rbproj file" });
      }
      res.json(details);
    } catch (err) {
      console.error('Parse failed:', err);
      res.status(500).json({ error: 'Could not read that file' });
    } finally {
      fs.unlink(req.file.path, () => {});
    }
  });

  router.post('/songs', requireAdmin, async (req, res) => {
    const song = {};
    for (const [key, raw] of Object.entries(req.body || {})) {
      if (!EDITABLE.includes(key)) return res.status(400).json({ error: `${key} can't be set` });
      const { value, error } = cleanField(key, raw);
      if (error) return res.status(400).json({ error });
      song[key] = value;
    }

    song.status = song.status || 'published';
    song.downloads = song.downloads || 0;
    song.drive_urls = song.drive_urls || [];
    if (!song.title || !song.artist) return res.status(400).json({ error: 'A title and artist are needed' });
    if (song.status === 'published' && song.drive_urls.length === 0) {
      return res.status(400).json({ error: 'Published songs need a Drive download link (or save it as a Draft)' });
    }
    song.dateUpdated = new Date();

    try {
      const { insertedId } = await songs.insertOne(song);
      res.status(201).json({ ...song, _id: insertedId.toString() });
    } catch (err) {
      console.error('Add song failed:', err);
      res.status(500).json({ error: 'Could not add the song' });
    }
  });

  router.patch('/songs/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid song ID' });

    const changes = {};
    for (const [key, raw] of Object.entries(req.body || {})) {
      if (key === 'bumpDate') continue;
      if (!EDITABLE.includes(key)) return res.status(400).json({ error: `${key} can't be edited` });
      const { value, error } = cleanField(key, raw);
      if (error) return res.status(400).json({ error });
      changes[key] = value;
    }
    if ('title' in changes && !changes.title) return res.status(400).json({ error: 'Title can\'t be empty' });
    if ('artist' in changes && !changes.artist) return res.status(400).json({ error: 'Artist can\'t be empty' });
    if (req.body.bumpDate === true) changes.dateUpdated = new Date();
    if (Object.keys(changes).length === 0) return res.status(400).json({ error: 'Nothing to change' });

    try {
      if ('title' in changes || 'artist' in changes) {
        const before = await songs.findOne({ _id: new ObjectId(id) });
        const renamed = before && ((('title' in changes) && changes.title !== before.title) || (('artist' in changes) && changes.artist !== before.artist));
        if (renamed && before.deezer && !['manual', 'off'].includes(before.deezer.status)) {
          await songs.updateOne({ _id: before._id }, { $unset: { deezer: '' } });
        }
      }
      const updated = await songs.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: changes },
        { returnDocument: 'after' }
      );
      if (!updated) return res.status(404).json({ error: 'Song not found' });
      res.json({ ...updated, _id: updated._id.toString(), status: updated.status || 'published' });
    } catch (err) {
      console.error('Edit failed:', err);
      res.status(500).json({ error: 'Edit failed' });
    }
  });

  return router;
};
