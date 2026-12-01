import {
  advance,
  emptyCounts,
  type Job,
  type Review,
  type ReviewPage,
  type Source,
  type Target,
} from './core.ts';

let connection: Promise<IDBDatabase> | undefined;
function db() {
  if (!connection)
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('tkshop-review-task', 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore('job');
        open.result
          .createObjectStore('reviews', { keyPath: 'id' })
          .createIndex('ordinal', 'ordinal', { unique: true });
      };
      open.onsuccess = () => {
        const result = open.result;
        result.onversionchange = () => {
          result.close();
          connection = undefined;
        };
        resolve(result);
      };
      open.onerror = () => {
        connection = undefined;
        reject(open.error);
      };
    });
  return connection;
}
function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  body: (tx: IDBTransaction) => Promise<T>,
) {
  const tx = (await db()).transaction(stores, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('临时存储事务已取消。'));
  });
  try {
    const value = await body(tx);
    await done;
    return value;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      /* May already be finished. */
    }
    await done.catch(() => undefined);
    throw error;
  }
}
async function load(tx: IDBTransaction): Promise<Job | undefined> {
  return request(tx.objectStore('job').get('active'));
}
async function save(tx: IDBTransaction, job: Job) {
  await request(tx.objectStore('job').put(job, 'active'));
}
export const currentJob = () => transact(['job'], 'readonly', load);
export const allReviews = (): Promise<Review[]> =>
  transact(['reviews'], 'readonly', (tx) =>
    request(tx.objectStore('reviews').index('ordinal').getAll()),
  );
export async function startJob(tab: number, source: Source, target: Target) {
  return transact(['job', 'reviews'], 'readwrite', async (tx) => {
    if (await load(tx)) throw new Error('请先完成或放弃当前任务。');
    const job: Job = {
      id: crypto.randomUUID(),
      revision: 1,
      tab,
      source,
      target,
      phase: 'collecting',
      page: 0,
      total: null,
      count: 0,
      lastIds: [],
      counts: emptyCounts(),
      note: '',
      issues: [],
      omit: [],
    };
    await request(tx.objectStore('reviews').clear());
    await save(tx, job);
    return job;
  });
}
export async function editJob(id: string, apply: (job: Job) => Job) {
  return transact(['job'], 'readwrite', async (tx) => {
    const job = await load(tx);
    if (!job || job.id !== id) throw new Error('当前任务已结束或已更换。');
    const updated = apply(job);
    await save(tx, updated);
    return updated;
  });
}
export function assertCurrent(current: Job, expected: Job) {
  if (
    current.revision !== expected.revision ||
    current.phase !== expected.phase ||
    current.id !== expected.id
  )
    throw new Error('任务状态已变更。');
}
export async function recordPage(expected: Job, page: ReviewPage, restart: boolean) {
  return transact(['job', 'reviews'], 'readwrite', async (tx) => {
    const current = await load(tx);
    if (!current) throw new Error('任务已结束。');
    assertCurrent(current, expected);
    const store = tx.objectStore('reviews');
    let base = current;
    if (restart) {
      await request(store.clear());
      base = { ...current, page: 0, count: 0, counts: emptyCounts(), total: null, lastIds: [] };
    }
    const rows = [...new Map(page.reviews.map((r) => [r.id, r])).values()];
    const exists = await Promise.all(rows.map((row) => request(store.getKey(row.id))));
    const fresh = rows.filter((_, i) => exists[i] === undefined);
    const updated = advance(base, page, fresh);
    await Promise.all(fresh.map((r, i) => request(store.add({ ...r, ordinal: base.count + i }))));
    await save(tx, updated);
    return updated;
  });
}
export async function clearJob(id: string, check: (job: Job) => boolean) {
  return transact(['job', 'reviews'], 'readwrite', async (tx) => {
    const job = await load(tx);
    if (!job || job.id !== id || !check(job)) return false;
    await Promise.all([
      request(tx.objectStore('reviews').clear()),
      request(tx.objectStore('job').delete('active')),
    ]);
    return true;
  });
}
