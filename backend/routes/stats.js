const express = require('express');
const { getStartOfTodayUTC, getStartOfMonthUTC } = require('../utils/dates');

const TZ = 'Australia/Sydney';
const PUBLISHED = { status: { $ne: 'draft' } };

module.exports = (db) => {
  const router = express.Router();
  const songs = db.collection('songs');
  const downloadsLog = db.collection('downloads-log');

  router.get('/summary', async (req, res) => {
    try {
      const published = await songs.find(PUBLISHED).project({ downloads: 1 }).toArray();
      const totalDownloads = published.reduce((sum, song) => sum + (song.downloads || 0), 0);
      const totalSongs = published.length;
      const avgDownloads = Math.ceil(totalDownloads / (totalSongs || 1));

      const todaysDownloads = await downloadsLog.countDocuments({ timestamp: { $gte: getStartOfTodayUTC() } });
      const monthlyDownloads = await downloadsLog.countDocuments({ timestamp: { $gte: getStartOfMonthUTC() } });

      res.json({ totalDownloads, totalSongs, avgDownloads, todaysDownloads, monthlyDownloads });
    } catch (err) {
      console.error('Failed to fetch summary stats:', err);
      res.status(500).json({ error: 'Failed to fetch summary stats' });
    }
  });

  router.get('/top-downloads', async (req, res) => {
    try {
      const list = await songs
        .find(PUBLISHED)
        .project({ title: 1, artist: 1, cover_url: 1, downloads: 1 })
        .sort({ downloads: -1 })
        .toArray();
      res.json(list.map(s => ({ ...s, _id: s._id.toString() })));
    } catch (err) {
      console.error('Failed to fetch top downloads:', err);
      res.status(500).json({ error: 'Failed to fetch top downloads' });
    }
  });

  router.get('/months', async (req, res) => {
    try {
      const rows = await downloadsLog.aggregate([
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$timestamp', timezone: TZ } } } },
        { $sort: { _id: -1 } }
      ]).toArray();
      res.json(rows.map(r => r._id));
    } catch (err) {
      console.error('Failed to fetch months:', err);
      res.status(500).json({ error: 'Failed to fetch months' });
    }
  });

  router.get('/daily', async (req, res) => {
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({ error: 'month must look like 2026-12' });
    }

    try {
      const [y, m] = month.split('-').map(Number);
      const from = new Date(Date.UTC(y, m - 1, 1) - 24 * 3600 * 1000);
      const to = new Date(Date.UTC(y, m, 1) + 24 * 3600 * 1000);

      const result = await downloadsLog.aggregate([
        { $match: { timestamp: { $gte: from, $lt: to } } },
        { $addFields: { day: { $dateToString: { format: '%Y-%m-%d', date: '$timestamp', timezone: TZ } } } },
        { $match: { day: { $regex: `^${month}-` } } },
        { $group: { _id: { day: '$day', songId: '$songId' }, count: { $sum: 1 } } },
        { $sort: { '_id.day': 1, count: -1 } },
        {
          $group: {
            _id: '$_id.day',
            total: { $sum: '$count' },
            topSong: { $first: '$_id.songId' },
            topCount: { $first: '$count' }
          }
        },
        { $lookup: { from: 'songs', localField: 'topSong', foreignField: '_id', as: 'song' } },
        { $unwind: { path: '$song', preserveNullAndEmptyArrays: true } },
        { $sort: { _id: 1 } }
      ]).toArray();

      res.json(result.map(r => ({
        date: r._id,
        total: r.total,
        topCount: r.topCount,
        title: r.song ? r.song.title : '(deleted song)',
        artist: r.song ? r.song.artist : '',
        cover_url: r.song ? r.song.cover_url : ''
      })));
    } catch (err) {
      console.error('Failed to fetch daily stats:', err);
      res.status(500).json({ error: 'Failed to fetch daily stats' });
    }
  });

  return router;
};
