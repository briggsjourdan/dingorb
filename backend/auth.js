const crypto = require('crypto');
const express = require('express');

const SESSION_COOKIE = 'dingo_session';
const FLAG_COOKIE = 'dingo_admin';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map();

const isConfigured = () =>
  Boolean(process.env.ADMIN_PASSWORD) &&
  Boolean(process.env.SESSION_SECRET) &&
  process.env.SESSION_SECRET.length >= 32;

if (!isConfigured()) {
  console.warn('[auth] ADMIN_PASSWORD and/or SESSION_SECRET (32+ chars) missing from .env; admin login is disabled.');
}

const hmac = (value) =>
  crypto.createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('base64url');

const safeEqual = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

function makeToken() {
  const expires = String(Date.now() + MAX_AGE_MS);
  return `${expires}.${hmac(expires)}`;
}

function tokenIsValid(token) {
  if (!token || !isConfigured()) return false;
  const [expires, sig] = token.split('.');
  if (!expires || !sig) return false;
  if (!safeEqual(sig, hmac(expires))) return false;
  return Number(expires) > Date.now();
}

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) {
      return decodeURIComponent(part.slice(i + 1).trim());
    }
  }
  return null;
}

const isAdmin = (req) => tokenIsValid(readCookie(req, SESSION_COOKIE));

function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  res.status(401).json({ error: 'Not logged in' });
}

function requireAdminPage(req, res, next) {
  if (isAdmin(req)) return next();
  res.redirect('/login/');
}

function cookieOptions(req, httpOnly) {
  return {
    httpOnly,
    sameSite: 'strict',
    secure: req.secure,
    maxAge: MAX_AGE_MS,
    path: '/'
  };
}

const router = express.Router();

router.post('/login', (req, res) => {
  if (!isConfigured()) {
    return res.status(503).json({ error: 'Login is not set up on the server.' });
  }

  const ip = req.ip;
  const now = Date.now();
  const rec = attempts.get(ip);
  if (rec && now - rec.first < WINDOW_MS && rec.count >= MAX_ATTEMPTS) {
    return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  }

  const password = (req.body && req.body.password) || '';
  if (!safeEqual(password, process.env.ADMIN_PASSWORD)) {
    if (!rec || now - rec.first >= WINDOW_MS) attempts.set(ip, { count: 1, first: now });
    else rec.count++;
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  attempts.delete(ip);
  res.cookie(SESSION_COOKIE, makeToken(), cookieOptions(req, true));
  res.cookie(FLAG_COOKIE, '1', cookieOptions(req, false));
  res.json({ success: true });
});

router.post('/logout', (req, res) => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.clearCookie(FLAG_COOKIE, { path: '/' });
  res.json({ success: true });
});

router.get('/me', (req, res) => {
  res.json({ admin: isAdmin(req) });
});

module.exports = { router, isAdmin, requireAdmin, requireAdminPage };
