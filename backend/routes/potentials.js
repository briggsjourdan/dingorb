const express = require('express');
const crypto = require('crypto');
const { ObjectId } = require('mongodb');
const { requireAdmin } = require('../auth');

const MAX_VOTES_PER_IP = 3;
const VOTE_BURST_LIMIT = 40;
const VOTE_BURST_WINDOW_MS = 60 * 1000;
const VOTER_ID = /^[a-f0-9-]{16,64}$/i;

const TEXT_LIMITS = { title: 200, artist: 200, notes: 2000 };

const hashIp = (ip) =>
  crypto.createHash('sha256').update(`${process.env.SESSION_SECRET || 'dingorb'}:${ip}`).digest('hex').slice(0, 32);

function cleanPotential(body, { partial = false } = {}) {
  const out = {};
  for (const key of ['title', 'artist', 'notes']) {
    if (body[key] === undefined) continue;
    const v = String(body[key] ?? '').trim();
    if (v.length > TEXT_LIMITS[key]) return { error: `${key} is too long` };
    out[key] = v;
  }
  if (body.year !== undefined) {
    if (body.year === '' || body.year === null) out.year = 0;
    else {
      const n = Number(body.year);
      if (!Number.isInteger(n) || n < 0 || n > 3000) return { error: 'year must be a whole number' };
      out.year = n;
    }
  }
  if (!partial || 'title' in out) {
    if (!out.title) return { error: 'A title is needed' };
  }
  if (!partial || 'artist' in out) {
    if (!out.artist) return { error: 'An artist is needed' };
  }
  return { value: out };
}

module.exports = (db) => {
  const router = express.Router();
  const potentials = db.collection('potentials');
  const votes = db.collection('potential-votes');
  const songs = db.collection('songs');

  if (typeof votes.createIndex === 'function') {
    votes.createIndex({ potentialId: 1, voter: 1 }, { unique: true }).catch(() => {});
    votes.createIndex({ potentialId: 1, ip: 1 }).catch(() => {});
  }

  const burst = new Map();
  const tooManyVotes = (ipHash) => {
    const now = Date.now();
    const rec = burst.get(ipHash);
    if (!rec || now - rec.first > VOTE_BURST_WINDOW_MS) {
      burst.set(ipHash, { first: now, count: 1 });
      return false;
    }
    rec.count++;
    return rec.count > VOTE_BURST_LIMIT;
  };

  const voterFrom = (req) => {
    const v = String(req.get('X-Voter') || (req.body && req.body.voter) || '');
    return VOTER_ID.test(v) ? v.toLowerCase() : null;
  };

  async function countsFor(ids) {
    if (!ids.length) return {};
    const rows = await votes.aggregate([
      { $match: { potentialId: { $in: ids } } },
      { $group: { _id: '$potentialId', n: { $sum: 1 } } }
    ]).toArray();
    return Object.fromEntries(rows.map(r => [r._id.toString(), r.n]));
  }

  router.get('/', async (req, res) => {
    try {
      const voter = voterFrom(req);
      const list = await potentials.find({}).toArray();
      const ids = list.map(p => p._id);
      const counts = await countsFor(ids);
      const mine = voter
        ? new Set((await votes.find({ voter, potentialId: { $in: ids } }).toArray()).map(v => v.potentialId.toString()))
        : new Set();
      res.json(list.map(p => {
        const id = p._id.toString();
        return {
          _id: id,
          title: p.title,
          artist: p.artist,
          year: p.year || 0,
          notes: p.notes || '',
          deezer: p.deezer ? { status: p.deezer.status, label: p.deezer.label || '', link: p.deezer.link || '' } : null,
          dateAdded: p.dateAdded,
          votes: counts[id] || 0,
          voted: mine.has(id)
        };
      }));
    } catch (err) {
      console.error('Failed to fetch potentials:', err);
      res.status(500).json({ error: 'Failed to fetch potentials' });
    }
  });

  router.post('/:id/vote', async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid song' });
    const voter = voterFrom(req);
    if (!voter) return res.status(400).json({ error: 'Missing voter id' });
    const ip = hashIp(req.ip);
    if (tooManyVotes(ip)) return res.status(429).json({ error: 'Slow down a little' });

    try {
      const potentialId = new ObjectId(id);
      const exists = await potentials.countDocuments({ _id: potentialId });
      if (!exists) return res.status(404).json({ error: 'Song not found' });

      const removed = await votes.deleteOne({ potentialId, voter });
      let voted = false;
      if (!removed.deletedCount) {
        const fromIp = await votes.countDocuments({ potentialId, ip });
        if (fromIp >= MAX_VOTES_PER_IP) {
          return res.status(429).json({ error: 'This connection has already voted for this song' });
        }
        try {
          await votes.insertOne({ potentialId, voter, ip, at: new Date() });
        } catch (err) {
          if (err && err.code !== 11000) throw err;
        }
        voted = true;
      }
      const total = await votes.countDocuments({ potentialId });
      res.json({ votes: total, voted });
    } catch (err) {
      console.error('Vote failed:', err);
      res.status(500).json({ error: 'Vote failed' });
    }
  });

  router.post('/', requireAdmin, async (req, res) => {
    const { value, error } = cleanPotential(req.body || {});
    if (error) return res.status(400).json({ error });
    try {
      const doc = { year: 0, notes: '', ...value, dateAdded: new Date() };
      const { insertedId } = await potentials.insertOne(doc);
      res.status(201).json({ ...doc, _id: insertedId.toString(), votes: 0, voted: false });
    } catch (err) {
      console.error('Add potential failed:', err);
      res.status(500).json({ error: 'Could not add it' });
    }
  });

  router.patch('/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid song' });
    const { value, error } = cleanPotential(req.body || {}, { partial: true });
    if (error) return res.status(400).json({ error });
    if (!Object.keys(value).length) return res.status(400).json({ error: 'Nothing to change' });
    try {
      const _id = new ObjectId(id);
      const before = await potentials.findOne({ _id });
      if (!before) return res.status(404).json({ error: 'Song not found' });
      const renamed = ('title' in value && value.title !== before.title) || ('artist' in value && value.artist !== before.artist);
      if (renamed && before.deezer && !['manual', 'off'].includes(before.deezer.status)) {
        await potentials.updateOne({ _id }, { $unset: { deezer: '' } });
      }
      const updated = await potentials.findOneAndUpdate(
        { _id },
        { $set: value },
        { returnDocument: 'after' }
      );
      if (!updated) return res.status(404).json({ error: 'Song not found' });
      res.json({ ...updated, _id: updated._id.toString() });
    } catch (err) {
      console.error('Edit potential failed:', err);
      res.status(500).json({ error: 'Could not save' });
    }
  });

  router.delete('/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid song' });
    try {
      const potentialId = new ObjectId(id);
      const { deletedCount } = await potentials.deleteOne({ _id: potentialId });
      if (!deletedCount) return res.status(404).json({ error: 'Song not found' });
      await votes.deleteMany({ potentialId });
      res.json({ success: true });
    } catch (err) {
      console.error('Delete potential failed:', err);
      res.status(500).json({ error: 'Could not delete' });
    }
  });

  router.post('/:id/start', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return res.status(400).json({ error: 'Invalid song' });
    try {
      const potentialId = new ObjectId(id);
      const p = await potentials.findOne({ _id: potentialId });
      if (!p) return res.status(404).json({ error: 'Song not found' });
      const draft = {
        title: p.title,
        artist: p.artist,
        year: p.year || 0,
        notes: '',
        status: 'draft',
        downloads: 0,
        drive_urls: [],
        dateUpdated: new Date(),
        ...(p.deezer && p.deezer.id ? { deezer: p.deezer } : {})
      };
      const { insertedId } = await songs.insertOne(draft);
      await potentials.deleteOne({ _id: potentialId });
      await votes.deleteMany({ potentialId });
      res.status(201).json({ songId: insertedId.toString() });
    } catch (err) {
      console.error('Start charting failed:', err);
      res.status(500).json({ error: 'Could not create the draft' });
    }
  });

  return router;
};
