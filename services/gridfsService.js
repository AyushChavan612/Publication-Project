/**
 * services/gridfsService.js
 * GridFS file storage helpers (upload / download / delete).
 */
const { ObjectId } = require('mongodb');
const { getDB, getBucket } = require('../config/mongodb');

async function upload(buffer, filename, contentType) {
  return new Promise((resolve, reject) => {
    const bucket = getBucket();
    const stream = bucket.openUploadStream(filename, { contentType });
    stream.end(buffer);
    stream.on('finish', () => resolve(stream.id.toString()));
    stream.on('error', reject);
  });
}

async function download(fileId) {
  return new Promise((resolve, reject) => {
    const bucket = getBucket();
    const chunks = [];
    const stream = bucket.openDownloadStream(new ObjectId(fileId));

    stream.on('data', chunk => chunks.push(chunk));
    stream.on('end', async () => {
      const fileMeta = await getDB()
        .collection('fs.files')
        .findOne({ _id: new ObjectId(fileId) });

      resolve({
        buffer: Buffer.concat(chunks),
        filename: fileMeta ? fileMeta.filename : 'download',
        contentType: fileMeta ? fileMeta.contentType : 'application/octet-stream',
      });
    });
    stream.on('error', reject);
  });
}

async function remove(fileId) {
  try {
    await getBucket().delete(new ObjectId(fileId));
  } catch (_) {
    // silently ignore — same behaviour as the original Python code
  }
}

module.exports = { upload, download, remove };
