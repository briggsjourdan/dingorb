const getStartOfTodayUTC = () => {
  const now = new Date();
  const utcNow = new Date(now.toISOString());
  return new Date(Date.UTC(utcNow.getUTCFullYear(), utcNow.getUTCMonth(), utcNow.getUTCDate()));
};

const getStartOfMonthUTC = () => {
  const now = new Date();
  const utcNow = new Date(now.toISOString());
  return new Date(Date.UTC(utcNow.getUTCFullYear(), utcNow.getUTCMonth(), 1));
};

module.exports = { getStartOfTodayUTC, getStartOfMonthUTC };
