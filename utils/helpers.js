/**
 * utils/helpers.js
 * Shared pure-utility functions (no external dependencies).
 */
const path = require('path');

/**
 * Check file extension and return a category string.
 */
function checkFileExtension(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.pdf') return 'PDF';
  if (['.jpg', '.jpeg', '.png'].includes(ext)) return 'image';
  return 'unknown';
}

/**
 * Format current date as YYYY-MM-DD HH:MM:SS
 */
function formatDatetime() {
  const now = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ` +
         `${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
}

/**
 * Format current date as YYYYMMDDHHmmss (for filenames).
 */
function formatTimestamp() {
  const now = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` +
         `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
}

/**
 * Sanitize filename (equivalent to werkzeug secure_filename).
 */
function secureFilename(filename) {
  return filename.replace(/[^a-zA-Z0-9_.\-]/g, '_');
}

/**
 * Parse a single CSV line handling quoted fields with commas/escaped quotes.
 */
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
  }
  result.push(current);
  return result;
}

module.exports = {
  checkFileExtension,
  formatDatetime,
  formatTimestamp,
  secureFilename,
  parseCSVLine,
};
