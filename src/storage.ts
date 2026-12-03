import {
  advance,
  emptyCounts,
  type Job,
  type Review,
  type ReviewPage,
  type Source,
} from './core.ts';
import { defaultOptions } from './formats.ts';
import { fail, msg } from './message.ts';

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
    tx.onabort = () => reject(tx.error ?? fail('error.storageAborted'));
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
  const job = await request<(Job & { exportedPhotos?: number }) | undefined>(
    tx.objectStore('job').get('active'),
  );
  // Version 0.1 stored a Shopify target and day-only reviews in these same stores.
  if (job && !job.options) {
    job.options = defaultOptions('okendo');
    if (job.phase === 'downloading') {
      job.report = {
        count: job.counts.eligible,
        photos: job.exportedPhotos ?? 0,
        filtered: 0,
        skipped: { noBody: job.counts.ratingsOnly, missingRequired: job.counts.invalid },
      };
    }
  }
  // Releases up to 0.3.0 stored rendered Chinese text. Keep showing it until the next step replaces it.
  if (job?.note) {
    job.notice ??= {
      tone: job.note.startsWith('已下载') ? 'success' : 'info',
      text: msg('legacy.text', { text: job.note }),
    };
    job.note = '';
  }
  if (job?.restartReason) {
    job.restart ??= msg('legacy.text', { text: job.restartReason });
    delete job.restartReason;
  }
  return job;
}
async function save(tx: IDBTransaction, job: Job) {
  await request(tx.objectStore('job').put(job, 'active'));
}
export const currentJob = () => transact(['job'], 'readonly', load);
export const allReviews = (id: string): Promise<Review[]> =>
  transact(['job', 'reviews'], 'readonly', async (tx) => {
    if ((await load(tx))?.id !== id) throw fail('error.batchReplaced');
    return request(tx.objectStore('reviews').index('ordinal').getAll());
  });
export async function startJob(tab: number, source: Source, replaceId?: string) {
  return transact(['job', 'reviews'], 'readwrite', async (tx) => {
    const previous = await load(tx);
    if (previous?.id !== replaceId || previous?.source.id === source.id) {
      throw fail('error.batchChanged');
    }
    const job: Job = {
      id: crypto.randomUUID(),
      revision: 1,
      tab,
      source,
      options: defaultOptions(),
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
    return { job, previous };
  });
}
export async function editJob(id: string, apply: (job: Job) => Job) {
  return transact(['job'], 'readwrite', async (tx) => {
    const job = await load(tx);
    if (!job || job.id !== id) throw fail('error.jobReplaced');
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
    throw fail('error.jobStateChanged');
}
export async function recordPage(expected: Job, page: ReviewPage, restart: boolean) {
  return transact(['job', 'reviews'], 'readwrite', async (tx) => {
    const current = await load(tx);
    if (!current) throw fail('error.jobFinished');
    assertCurrent(current, expected);
    const store = tx.objectStore('reviews');
    let base = current;
    if (restart) {
      await request(store.clear());
      base = {
        ...current,
        page: 0,
        count: 0,
        counts: emptyCounts(),
        total: null,
        lastIds: [],
        repeats: 0,
        pageSize: undefined,
        unlisted: undefined,
      };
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
export async function clearJob(id: string) {
  return transact(['job', 'reviews'], 'readwrite', async (tx) => {
    const job = await load(tx);
    if (!job || job.id !== id) throw fail('error.batchReplaced');
    await Promise.all([
      request(tx.objectStore('reviews').clear()),
      request(tx.objectStore('job').delete('active')),
    ]);
    return job;
  });
}
