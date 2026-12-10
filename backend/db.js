const { MongoClient } = require('mongodb');

const client = new MongoClient(process.env.MONGO_URI, {
  serverApi: { version: '1' },
  tls: true
});

async function connectDb() {
  await client.connect();
  return client.db('songs-database');
}

module.exports = { client, connectDb };
