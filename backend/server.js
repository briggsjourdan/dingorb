const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');

const { connectDb } = require('./db');
const auth = require('./auth');
const songsRoutes = require('./routes/songs');
const statsRoutes = require('./routes/stats');
const potentialsRoutes = require('./routes/potentials');
const previewsRoutes = require('./routes/previews');

const app = express();
const port = process.env.PORT || 9000;
const WEB_DIR = path.join(__dirname, '..', 'web');

app.set('trust proxy', 1);

app.get('/health', (_req, res) => res.sendStatus(204));
app.head('/health', (_req, res) => res.sendStatus(204));

app.use(cors());
app.use(express.json());

app.use('/api/auth', auth.router);

app.use('/dashboard', auth.requireAdminPage);
app.use('/login', (req, res, next) => (auth.isAdmin(req) ? res.redirect('/dashboard/') : next()));

app.use(express.static(WEB_DIR));

async function startServer() {
  try {
    const db = await connectDb();

    app.use('/api/stats', auth.requireAdmin, statsRoutes(db));
    app.use('/api/potentials', potentialsRoutes(db));
    app.use('/api/preview', previewsRoutes(db));
    app.use('/api', songsRoutes(db));

    app.get('*', (req, res) => {
      res.sendFile(path.join(WEB_DIR, 'index.html'));
    });

    app.listen(port, () => {
      console.log(`Server is running at http://localhost:${port}`);
    });

  } catch (err) {
    console.error('Failed to connect to MongoDB:', err);
    process.exit(1);
  }
}

startServer();
