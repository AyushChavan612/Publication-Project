/**
 * config/mongodb.js
 * MongoDB connection + GridFSBucket initialization.
 */
const { MongoClient, GridFSBucket } = require('mongodb');

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) {
  throw new Error('MONGO_URI not set in .env (MongoDB Atlas connection string).');
}

let mongoDB;
let gridFSBucket;

async function connectMongo() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  mongoDB = client.db(); // uses DB name from the URI
  gridFSBucket = new GridFSBucket(mongoDB);
  console.log('✅  MongoDB connected, GridFS ready.');
}

function getDB() {
  return mongoDB;
}

function getBucket() {
  return gridFSBucket;
}

module.exports = { connectMongo, getDB, getBucket };
