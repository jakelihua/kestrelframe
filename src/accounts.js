import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const minute = 60_000;
export const sessionSeconds = 7 * 24 * 60 * 60;
const inviteMilliseconds = 48 * 60 * minute;
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const derive = promisify(scrypt);
const dummySalt = randomBytes(16);
const digest = (value) => createHash('sha256').update(value).digest();
const token = () => randomBytes(32).toString('base64url');

export class AccountError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function username(value) {
  const name = typeof value === 'string' && value.trim().toLowerCase();
  if (!name || !usernamePattern.test(name)) throw new AccountError(400, '用户名须为 3–32 位英文字母、数字、点、下划线或连字符，首位为字母或数字。');
  return name;
}

async function privateDirectory(path) {
  await mkdir(path, { mode: 0o700 }).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
  const info = await lstat(path);
  if (!info.isDirectory() || (info.mode & 0o077)) throw new Error('账号数据目录须为仅所有者可访问的真实目录。');
  return path;
}

function passwordHash(password, salt) {
  return derive(password, salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
}

export async function openAccounts(root) {
  // Loading SQLite only for the optional account mode preserves older Node 22 desktop installs.
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    throw new Error('邀请模式需要支持 node:sqlite 的 Node.js（22.13 或更新版本）。');
  }
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directory = await privateDirectory(join(await realpath(root), '.kestrelframe-accounts'));
  const workspaces = await privateDirectory(join(directory, 'workspaces'));
  const db = new DatabaseSync(join(directory, 'accounts.sqlite'));
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      salt BLOB NOT NULL,
      verifier BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS invites (
      name TEXT PRIMARY KEY,
      digest BLOB NOT NULL,
      expires INTEGER NOT NULL,
      reset INTEGER NOT NULL CHECK (reset IN (0, 1))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      digest BLOB PRIMARY KEY,
      member TEXT NOT NULL REFERENCES members(id),
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
  `);
  const findMember = db.prepare('SELECT id, salt, verifier FROM members WHERE name = ?');
  const findInvite = db.prepare('SELECT reset FROM invites WHERE name = ? AND digest = ? AND expires > ?');
  const activeInvite = db.prepare('SELECT 1 FROM invites WHERE name = ? AND expires > ?');
  const insertMember = db.prepare('INSERT INTO members VALUES (?, ?, ?, ?)');
  const revokeSession = db.prepare('DELETE FROM sessions WHERE digest = ?');

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function startSession(member, previous) {
    const secret = token();
    const now = Date.now();
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(now);
    if (previous) revokeSession.run(digest(previous));
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(secret), member, now + sessionSeconds * 1000);
    return secret;
  }

  async function makePassword(password) {
    if (password.length < 12) throw new AccountError(400, '密码至少需要 12 个字符。');
    const salt = randomBytes(16);
    return { salt, verifier: await passwordHash(password, salt) };
  }

  return {
    invite(value, reset = false) {
      const name = username(value);
      const code = token();
      transaction(() => {
        const exists = Boolean(findMember.get(name));
        if (reset !== exists) throw new Error(reset ? '找不到需要重置密码的账号。' : '账号已开通，可为其生成密码重置码。');
        db.prepare('INSERT OR REPLACE INTO invites VALUES (?, ?, ?, ?)')
          .run(name, digest(code), Date.now() + inviteMilliseconds, Number(reset));
      });
      return { name, code };
    },
    async register(name, password, previous) {
      function available() {
        if (findMember.get(name) || activeInvite.get(name, Date.now())) {
          throw new AccountError(409, '此用户名当前无法注册，请换一个。');
        }
      }
      available();
      const { salt, verifier } = await makePassword(password);
      return transaction(() => {
        available();
        const id = randomUUID();
        insertMember.run(id, name, salt, verifier);
        return startSession(id, previous);
      });
    },
    async activate(name, password, code, previous) {
      const invalid = () => new AccountError(400, '邀请码无效、已使用或已过期，请联系邀请人。');
      if (typeof code !== 'string' || !tokenPattern.test(code)) throw invalid();
      const codeHash = digest(code);
      if (!findInvite.get(name, codeHash, Date.now())) throw invalid();
      const { salt, verifier } = await makePassword(password);
      return transaction(() => {
        const invite = findInvite.get(name, codeHash, Date.now());
        const existing = findMember.get(name);
        if (!invite || Boolean(invite.reset) !== Boolean(existing)) throw invalid();
        const id = existing?.id || randomUUID();
        if (existing) {
          db.prepare('UPDATE members SET salt = ?, verifier = ? WHERE id = ?').run(salt, verifier, id);
          db.prepare('DELETE FROM sessions WHERE member = ?').run(id);
        } else insertMember.run(id, name, salt, verifier);
        db.prepare('DELETE FROM invites WHERE name = ?').run(name);
        return startSession(id, previous);
      });
    },
    async login(name, password, previous) {
      const member = findMember.get(name);
      const hash = await passwordHash(password, member?.salt || dummySalt);
      const denied = () => new AccountError(401, '用户名或密码不正确。');
      if (!member || !timingSafeEqual(hash, member.verifier)) throw denied();
      return transaction(() => {
        if (!Buffer.from(member.salt).equals(findMember.get(name)?.salt || dummySalt)) throw denied();
        return startSession(member.id, previous);
      });
    },
    inspect(secret) {
      if (!secret) return null;
      return db.prepare(`
        SELECT members.id, members.name FROM sessions
        JOIN members ON members.id = sessions.member
        WHERE sessions.digest = ? AND sessions.expires > ?
      `).get(digest(secret), Date.now()) || null;
    },
    logout(secret) {
      if (secret) revokeSession.run(digest(secret));
    },
    workspace(id) {
      return privateDirectory(join(workspaces, id));
    },
    close() {
      db.close();
    },
  };
}

export function limitAuthentication() {
  let starts = 0;
  let total = 0;
  let pending = 0;
  const attempts = new Map();
  return async (body, operation, action) => {
    const now = Date.now();
    if (now >= starts + 5 * minute) {
      starts = now;
      total = 0;
      attempts.clear();
    }
    const name = username(body.username);
    const password = body.password;
    if (typeof password !== 'string' || !password || password.length > 128) {
      throw new AccountError(400, '请输入 1–128 个字符的密码。');
    }
    const key = operation + ':' + name;
    const count = attempts.get(key) || 0;
    if (total >= 120 || count >= 8 || pending >= 2) {
      throw new AccountError(429, '请求较多，请稍后再试。');
    }
    total++;
    attempts.set(key, count + 1);
    pending++;
    try {
      const result = await action(name, password);
      attempts.delete(key);
      return result;
    } finally {
      pending--;
    }
  };
}

export function readSessionCookie(header, name) {
  const prefix = name + '=';
  const parts = (header || '').split(';').map((part) => part.trim()).filter((part) => part.startsWith(prefix));
  const value = parts.length === 1 ? parts[0].slice(prefix.length) : '';
  return tokenPattern.test(value) ? value : undefined;
}
