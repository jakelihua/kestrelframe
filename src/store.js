import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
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

const lockHost = hostname();
const ownerPattern = /^owner-[0-9a-f-]{36}$/;
const busyLock = () => new Error('该工作区或会话正在运行，或无法确认现有锁已释放。');

function gone(owner) {
  if (owner.host !== lockHost || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) return false;
  try {
    process.kill(owner.pid, 0);
    return false;
  } catch (error) {
    return error.code === 'ESRCH';
  }
}

async function removeDeadOwner(lock) {
  try {
    if (!(await lstat(lock)).isDirectory()) throw busyLock();
    const entries = await readdir(lock, { withFileTypes: true });
    if (!entries.length) return;
    const [entry] = entries;
    if (entries.length !== 1 || !entry.isFile() || !ownerPattern.test(entry.name)) throw busyLock();
    const path = join(lock, entry.name);
    const owner = JSON.parse(await readFile(path, 'utf8'));
    if (!owner || !gone(owner)) throw busyLock();
    // The filename belongs to this acquisition only. A concurrent recovery
    // cannot remove the next owner's file, even if the directory was replaced.
    await unlink(path);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function acquire(staging, lock) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      // Publish the owner and lock together. A nonempty lock directory cannot
      // be replaced; an empty one is either released or left by the old format.
      await rename(staging, lock);
      return;
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
      await removeDeadOwner(lock);
    }
  }
  throw busyLock();
}

async function release(lock, owner) {
  await unlink(join(lock, owner));
  try {
    await rmdir(lock);
  } catch (error) {
    // Another caller may already have replaced the empty directory.
    if (!['ENOENT', 'EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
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
  const planLimits = join(directory, 'side-hustle-limits.json');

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
    async loadPlanLimits() {
      await prepare();
      try {
        const info = await lstat(planLimits);
        if (!info.isFile() || info.nlink !== 1) throw new Error('投入上限必须保存在工作区内的普通文件。');
        return JSON.parse(await readFile(planLimits, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return {};
        throw error;
      }
    },
    async savePlanLimits(limits) {
      await prepare();
      await atomicWrite(planLimits, JSON.stringify(limits, null, 2) + '\n');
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
      const owner = 'owner-' + randomUUID();
      const staging = await mkdtemp(join(directory, '.harness-lock-'));
      try {
        await writeFile(join(staging, owner), JSON.stringify({ pid: process.pid, host: lockHost }), { flag: 'wx', mode: 0o600 });
        await acquire(staging, lock);
        try {
          return await operation();
        } finally {
          await release(lock, owner);
        }
      } finally {
        await rm(staging, { recursive: true, force: true });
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
