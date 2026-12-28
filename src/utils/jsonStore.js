import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export const dataFile = (name) => path.resolve(process.env.DATA_DIR || 'data', name);

// One instance per file in one bot process. Updates and disk writes share a queue.
export const createJsonStore = (file, { saveDelayMs = 0, logger = console } = {}) => {
  let data;
  let queue = Promise.resolve();
  let dirty = false;
  let saveTimer;

  const enqueue = (task) => {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  };

  const load = async () => {
    if (data !== undefined) return;
    try {
      data = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!data || Array.isArray(data) || typeof data !== 'object') {
        data = undefined;
        throw new Error(`Invalid JSON object in ${file}`);
      }
    } catch (error) {
      // Corrupt or unreadable files must never be replaced with empty data.
      if (error.code !== 'ENOENT') {
        data = undefined;
        throw error;
      }
      data = {};
    }
  };

  const write = async (value) => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    const handle = await fs.open(temporary, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(JSON.stringify(value, null, 2), 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await fs.rename(temporary, file);
    } catch (error) {
      await fs.rm(temporary, { force: true });
      throw error;
    }
  };

  const scheduleSave = () => {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      flush().catch((error) => {
        logger.error(`Error saving ${file}:`, error);
        if (dirty) scheduleSave();
      });
    }, saveDelayMs);
    saveTimer.unref?.();
  };

  const flush = () => enqueue(async () => {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (!dirty) return;
    await write(data);
    dirty = false;
  });

  const entryValue = key => Object.hasOwn(data, key) ? data[key] : undefined;
  const commit = async next => {
    if (saveDelayMs > 0) {
      dirty = true;
      scheduleSave();
    } else {
      // Immediate writes must succeed before the new state becomes visible.
      await write(next);
    }
    data = next;
  };

  return {
    initialize: () => enqueue(load),
    readEntry: key => enqueue(async () => {
      await load();
      return structuredClone(entryValue(key));
    }),
    // Mutate an isolated record, assign entry.value to create it or clear it
    // with undefined. The queue also covers asynchronous reward callbacks.
    updateEntry: (key, mutate) => enqueue(async () => {
      await load();
      const previous = entryValue(key);
      const entry = { value: structuredClone(previous) };
      const result = structuredClone(await mutate(entry));
      if (isDeepStrictEqual(previous, entry.value)) return result;

      // Detach any references retained by the caller before publishing.
      const value = structuredClone(entry.value);
      const next = saveDelayMs > 0 ? data : { ...data };
      if (value === undefined) delete next[key];
      else Object.defineProperty(next, key, { value, enumerable: true, writable: true, configurable: true });
      await commit(next);
      return result;
    }),
    read: () => enqueue(async () => {
      await load();
      return structuredClone(data);
    }),
    update: (mutate) => enqueue(async () => {
      await load();
      const next = structuredClone(data);
      // Multi-record operations can identify a replay without comparing
      // the entire file. Discarding this draft preserves any pending flush.
      let discarded = false;
      const discard = () => { discarded = true; };
      const result = structuredClone(await mutate(next, discard));
      if (!discarded) await commit(next);
      return result;
    }),
    flush,
  };
};
