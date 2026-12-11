'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const BASE_DIR = process.env.IMPORT_STORAGE_DIR
  ? path.resolve(process.env.IMPORT_STORAGE_DIR)
  : path.join(process.cwd(), 'storage', 'imports');

function safeKey(storageKey) {
  const resolved = path.resolve(BASE_DIR, storageKey);
  if (!resolved.startsWith(`${BASE_DIR}${path.sep}`)) throw new Error('Invalid import storage key');
  return resolved;
}

async function saveFile(jobUid, buffer, filename) {
  await fs.mkdir(BASE_DIR, { recursive: true, mode: 0o700 });
  const extension = path.extname(String(filename || '')).toLowerCase() === '.csv' ? '.csv' : '.xlsx';
  const storageKey = `${jobUid}${extension}`;
  await fs.writeFile(safeKey(storageKey), buffer, { mode: 0o600 });
  return storageKey;
}

async function readFile(storageKey) {
  return fs.readFile(safeKey(storageKey));
}

async function deleteFile(storageKey) {
  try { await fs.unlink(safeKey(storageKey)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

module.exports = { saveFile, readFile, deleteFile, BASE_DIR };
