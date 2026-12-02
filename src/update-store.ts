export type Folder = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
};
export const readwrite = { mode: 'readwrite' } as const;
export interface Pending {
  version: string;
  stage: 'queued' | 'writing' | 'switching' | 'permission' | 'failed';
  note: string;
  retryAt?: number;
}
export interface UpdateState {
  latest?: string;
  nextCheck?: number;
  failures?: number;
  checkError?: string;
  pending?: Pending;
  installed?: string;
}
let opening: Promise<IDBDatabase> | undefined;
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('tkshop-extension-updates', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('updates');
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        opening = undefined;
      };
      resolve(db);
    };
    request.onerror = () => {
      opening = undefined;
      reject(request.error);
    };
  }));
}
export async function stored<T>(key: string): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const req = db.transaction('updates').objectStore('updates').get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function saveValue(key: string, value: unknown) {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('updates', 'readwrite');
    tx.objectStore('updates').put(value, key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}
export const updateState = async (): Promise<UpdateState> =>
  (await stored<UpdateState>('state')) ?? {};
export async function changeState(edit: (state: UpdateState) => void) {
  const db = await database();
  return new Promise<UpdateState>((resolve, reject) => {
    const tx = db.transaction('updates', 'readwrite');
    const store = tx.objectStore('updates');
    const req = store.get('state');
    let state: UpdateState;
    let error: unknown;
    req.onsuccess = () => {
      try {
        state = req.result ?? {};
        edit(state);
        store.put(state, 'state');
      } catch (e) {
        error = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(state);
    tx.onabort = () => reject(error ?? tx.error);
  });
}
export function confirmUpdate(state: UpdateState, version: string) {
  if (state.pending && state.pending.version !== version)
    throw new Error('已有确认的更新正在处理。');
  if (!state.pending || ['failed', 'permission'].includes(state.pending.stage))
    state.pending = { version, stage: 'queued', note: '已确认更新，正在准备。' };
}
export function waitReason(phase?: string) {
  switch (phase) {
    case 'collecting':
      return '采集完成或暂停后将自动更新。';
    case 'checking':
      return '图片预检完成后将自动更新。';
    case 'downloading':
      return 'CSV 下载完成后将自动更新。';
    default:
      return '';
  }
}
