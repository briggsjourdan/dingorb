const SUBGENRE_NAMES = {
  rhythmandblues: 'Rhythm and Blues',
  hiphop: 'Hip-Hop',
  triphop: 'Trip-Hop',
  folkrock: 'Folk Rock',
  indierock: 'Indie Rock',
  poprock: 'Pop-Rock',
  popdance: 'Pop/Dance',
  hardrock: 'Hard Rock',
  classicrock: 'Classic Rock',
  southernrock: 'Southern Rock',
  progrock: 'Prog Rock',
  numetal: 'Nu-Metal',
  deathmetal: 'Death Metal',
  blackmetal: 'Black Metal',
  speedmetal: 'Speed Metal',
  drumandbass: 'Drum and Bass',
  alternativerap: 'Alternative Rap',
  synthpop: 'Synthpop',
  postpunk: 'Post-Punk',
  postrock: 'Post-Rock',
  poppunk: 'Pop-Punk'
};

const cleanSubGenre = (val) => {
  if (!val) return '';
  const key = val.replace(/^subgenre_/, '');
  if (SUBGENRE_NAMES[key]) return SUBGENRE_NAMES[key];
  return key.charAt(0).toUpperCase() + key.slice(1);
};

const getString = (text, key) => {
  const re = new RegExp(`\\(\\s*['"]${key}['"]\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*\\)`, 'i');
  const m = text.match(re);
  return m ? m[1].replace(/\\(.)/g, '$1') : '';
};

const getSymbol = (text, key) => {
  const m = text.match(new RegExp(`\\(\\s*['"]${key}['"]\\s+'([^']*)'\\s*\\)`, 'i'));
  return m ? m[1] : '';
};

const getNumber = (text, key) => {
  const m = text.match(new RegExp(`\\(\\s*['"]${key}['"]\\s+(-?\\d+)\\s*\\)`, 'i'));
  return m ? parseInt(m[1], 10) : 0;
};

const isInstrumentEnabled = (text, instrument) => {
  const re = new RegExp(`\\(\\s*['"]${instrument}['"][\\s\\S]*?\\(\\s*['"]enabled['"]\\s+(\\d)\\s*\\)`, 'i');
  const m = text.match(re);
  return m ? m[1] === '1' : false;
};

const parseRbproj = (text) => {
  const guitar = isInstrumentEnabled(text, 'guitar');
  const bass = isInstrumentEnabled(text, 'bass');
  const drums = isInstrumentEnabled(text, 'drum_kit');
  const vocals = isInstrumentEnabled(text, 'vocals');
  const keys = isInstrumentEnabled(text, 'keys');

  const rank = (on, key) => (on ? getNumber(text, key) : 0);

  return {
    title: getString(text, 'song_name'),
    artist: getString(text, 'artist_name'),
    album: getString(text, 'album_name'),
    genre: cleanSubGenre(getSymbol(text, 'sub_genre')),
    year: getNumber(text, 'year_released'),
    rank_guitar: rank(guitar, 'rank_guitar'),
    rank_bass: rank(bass, 'rank_bass'),
    rank_drum: rank(drums, 'rank_drum'),
    rank_vocals: rank(vocals, 'rank_vocals'),
    rank_keys: rank(keys, 'rank_keys'),
    rank_pro_keys: rank(keys, 'rank_pro_keys'),
    vocal_parts: vocals ? getNumber(text, 'vocal_parts') : 0
  };
};

module.exports = { parseRbproj, isInstrumentEnabled };
