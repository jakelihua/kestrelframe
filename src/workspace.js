import { createHash } from 'node:crypto';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';

const MAX_BYTES = 32_000;
const privateName = /^(?:\.git|\.harness|\.kestrelframe-accounts|node_modules|\.env(?:\..*)?|\.npmrc|\.ssh|.*\.(?:pem|key|p12))$/i;
const digest = (value) => createHash('sha256').update(value).digest('hex');

export async function createWorkspace(directory) {
  const root = await realpath(directory);
  if (!(await lstat(root)).isDirectory()) throw new Error('工作区必须是目录。');

  async function resolve(path, allowMissing = false) {
    if (path === '.') return root;
    if (typeof path !== 'string' || path.length > 512 || /[\\:\x00-\x1f]/.test(path)) {
      throw new Error('请提供工作区相对路径。');
    }
    const parts = path.split('/');
    let current = root;
    for (const [index, part] of parts.entries()) {
      if (!part || part === '.' || part === '..' || privateName.test(part)) {
        throw new Error('路径超出工作区或不可访问。');
      }
      current = join(current, part);
      const info = await lstat(current).catch((error) => {
        if (allowMissing && index === parts.length - 1 && error.code === 'ENOENT') return null;
        throw error;
      });
      if (info?.isSymbolicLink()) throw new Error('工作区工具拒绝符号链接。');
    }
    return current;
  }

  async function snapshot(path) {
    const file = await resolve(path, true);
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!handle) return { file, text: null, hash: null, mode: null };
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > MAX_BYTES || info.nlink !== 1) {
        throw new Error('仅支持 32 KB 以内的普通文本文件。');
      }
      const buffer = Buffer.alloc(MAX_BYTES + 1);
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, null);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      const bytes = buffer.subarray(0, offset);
      if (offset > MAX_BYTES || bytes.includes(0)) throw new Error('文件过大或包含二进制数据。');
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      return { file, text, hash: digest(bytes), mode: info.mode & 0o777 };
    } finally {
      await handle.close();
    }
  }

  return {
    root,
    snapshot,
    async list(path) {
      const entries = await readdir(await resolve(path), { withFileTypes: true });
      return entries
        .filter((item) => !privateName.test(item.name) && (item.isDirectory() || item.isFile()))
        .map((item) => item.name + (item.isDirectory() ? '/' : ''))
        .sort()
        .slice(0, 100);
    },
    async read(path) {
      const { text } = await snapshot(path);
      if (text === null) throw new Error('文件不存在。');
      return text;
    },
    async propose(path, content) {
      if (typeof content !== 'string' || content.includes('\0') || Buffer.byteLength(content) > MAX_BYTES) {
        throw new Error('变更内容必须是 32 KB 以内的文本。');
      }
      const before = await snapshot(path);
      return { path, before: before.text, beforeHash: before.hash, after: content, afterHash: digest(content) };
    },
  };
}
