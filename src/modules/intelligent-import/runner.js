'use strict';

const running = new Set();

function enqueue(key, task) {
  if (running.has(key)) return false;
  running.add(key);
  setImmediate(async () => {
    try { await task(); } catch (error) { console.error('[intelligent-import]', key, error.message); } finally { running.delete(key); }
  });
  return true;
}

function isRunning(key) { return running.has(key); }

module.exports = { enqueue, isRunning };
