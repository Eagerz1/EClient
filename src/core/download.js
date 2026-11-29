'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

async function sha1File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha1');
    fs.createReadStream(file).on('error', reject).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex')));
  });
}

async function fileOk(file, { sha1, size, verify }) {
  try {
    const st = await fsp.stat(file);
    if (size != null && st.size !== size) return false;
    if (verify && sha1) return (await sha1File(file)) === sha1;
    return true;
  } catch { return false; }
}

async function fetchJson(url, { signal } = {}) {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
  return res.json();
}

/** Download one file to disk with retries and sha1 verification. */
async function downloadFile(task, { signal, retries = 3 } = {}) {
  if (await fileOk(task.path, { ...task, verify: task.verify !== false })) return false;
  await fsp.mkdir(path.dirname(task.path), { recursive: true });
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(task.url, { signal });
      if (!res.ok) throw new Error(`GET ${task.url} → HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (task.sha1) {
        const got = crypto.createHash('sha1').update(buf).digest('hex');
        if (got !== task.sha1) throw new Error(`sha1 mismatch for ${task.url}`);
      }
      const tmp = `${task.path}.part`;
      await fsp.writeFile(tmp, buf);
      await fsp.rename(tmp, task.path);
      if (task.executable && process.platform !== 'win32') await fsp.chmod(task.path, 0o755);
      return true;
    } catch (err) {
      if (signal && signal.aborted) throw err;
      lastErr = err;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}

/** Run download tasks with a concurrency limit, reporting progress. */
async function downloadAll(tasks, { concurrency = 12, onProgress = () => {}, signal } = {}) {
  const total = tasks.length;
  let done = 0;
  let i = 0;
  const worker = async () => {
    while (i < tasks.length) {
      const task = tasks[i++];
      await downloadFile(task, { signal });
      done++;
      onProgress({ done, total, file: path.basename(task.path) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
}

module.exports = { sha1File, fileOk, fetchJson, downloadFile, downloadAll };
