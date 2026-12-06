import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const workspaceWriteLock = '00000000-0000-0000-0000-000000000000';

export async function atomicWrite(path, content, { mode = 0o600, create = false } = {}) {
  const temp = join(dirname(path), '.harness-tmp-' + randomUUID());
  try {
    await writeFile(temp, content, { flag: 'wx', mode });
    if (create) await link(temp, path);
    else await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export function validateSessionId(id) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) {
    throw new Error('会话 ID 格式无效。');
  }
}

export function createStore(root) {
  const directory = join(root, '.harness');

  async function prepare() {
    await mkdir(directory, { mode: 0o700 }).catch((error) => {
      if (error.code !== 'EEXIST') throw error;
    });
    if (!(await lstat(directory)).isDirectory()) throw new Error('.harness 必须是真实目录。');
  }

  function file(id) {
    validateSessionId(id);
    return join(directory, id + '.json');
  }

  const journal = join(directory, 'side-hustle.json');

  return {
    async loadJournal() {
      await prepare();
      try {
        const info = await lstat(journal);
        if (!info.isFile() || info.nlink !== 1) throw new Error('副业档案必须是真实文件。');
        return JSON.parse(await readFile(journal, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    },
    async saveJournal(entries) {
      await prepare();
      await atomicWrite(journal, JSON.stringify(entries, null, 2) + '\n');
    },
    async list() {
      await prepare();
      return (await readdir(directory, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.json$/.test(entry.name))
        .map((entry) => entry.name.slice(0, -5));
    },
    async withLock(id, operation) {
      const lock = file(id) + '.lock';
      await prepare();
      await mkdir(lock, { mode: 0o700 }).catch((error) => {
        if (error.code === 'EEXIST') throw new Error('该工作区或会话正在运行，或存在中断留下的锁。');
        throw error;
      });
      try {
        return await operation();
      } finally {
        await rm(lock, { recursive: true });
      }
    },
    async load(id) {
      await prepare();
      const path = file(id);
      if (!(await lstat(path)).isFile()) throw new Error('会话文件无效。');
      return JSON.parse(await readFile(path, 'utf8'));
    },
    async save(session) {
      await prepare();
      await atomicWrite(file(session.id), JSON.stringify(session, null, 2) + '\n');
    },
  };
}
