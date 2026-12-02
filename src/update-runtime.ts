import { currentJob } from './storage.ts';
import { problem } from './core.ts';
import { newer } from './update-package.ts';
import { downloadRelease, latestVersion, ReleaseNetworkError } from './update-network.ts';
import { installFiles, readInstalledMarker, verifyDirectory } from './update-install.ts';
import {
  changeState,
  confirmUpdate,
  readwrite,
  saveValue,
  stored,
  updateState,
  waitReason,
  type Folder,
  type Pending,
} from './update-store.ts';

const current = chrome.runtime.getManifest().version;
const checkAlarm = 'tk-update-check';
const applyAlarm = 'tk-update-pending';
const taskLock = 'tkshop-update-and-task';
const minute = 60000;
export function pageURL(name: string) {
  return new URL(
    name,
    chrome.runtime.getURL(chrome.runtime.getManifest().side_panel!.default_path!),
  ).href;
}
function notify() {
  void chrome.runtime.sendMessage({ channel: 'tk-update-changed' }).catch(() => {});
}
async function present() {
  const state = await updateState();
  await chrome.action.setBadgeText({
    text: state.latest && newer(state.latest, current) ? 'NEW' : '',
  });
  notify();
}
async function check() {
  await navigator.locks.request(checkAlarm, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const cached = await updateState();
    if ((cached.nextCheck ?? 0) > Date.now()) {
      await chrome.alarms.create(checkAlarm, { when: cached.nextCheck! });
      await present();
      return;
    }
    try {
      const latest = await latestVersion();
      await changeState((s) => {
        s.latest = latest;
        s.nextCheck = Date.now() + 360 * minute;
        s.failures = 0;
        delete s.checkError;
      });
    } catch (e) {
      await changeState((s) => {
        s.failures = Math.min(8, (s.failures ?? 0) + 1);
        s.nextCheck = Math.max(
          Date.now() + Math.min(360, 5 * 2 ** (s.failures - 1)) * minute,
          e instanceof ReleaseNetworkError ? e.retryAt : 0,
        );
        s.checkError = problem(e) + ' 稍后自动检查。';
      });
    }
    await chrome.alarms.create(checkAlarm, { when: (await updateState()).nextCheck! });
    await present();
  });
}
async function mark(version: string, stage: Pending['stage'], note: string, retryAt?: number) {
  await changeState((s) => {
    if (s.pending?.version === version) s.pending = { version, stage, note, retryAt };
  });
  notify();
}
async function apply() {
  await navigator.locks.request(taskLock, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const pending = (await updateState()).pending;
    if (!pending) {
      await chrome.alarms.clear(applyAlarm);
      return;
    }
    const { version } = pending;
    if (!newer(version, current)) {
      await changeState((s) => {
        if (current === version) s.installed = current;
        delete s.pending;
      });
      await chrome.alarms.clear(applyAlarm);
      await present();
      return;
    }
    if (pending.stage === 'permission' || pending.stage === 'failed') {
      await chrome.alarms.clear(applyAlarm);
      return;
    }
    if ((pending.retryAt ?? 0) > Date.now()) return;
    // Recreate on each fresh browser session. An interrupted worker resumes against the same target.
    if (!(await chrome.alarms.get(applyAlarm)))
      await chrome.alarms.create(applyAlarm, { periodInMinutes: 1 });
    try {
      const reason = waitReason((await currentJob())?.phase);
      if (reason) {
        if (reason !== pending.note) await mark(version, 'queued', reason);
        return;
      }
      const folder = await stored<Folder>('folder');
      if (!folder || (await folder.queryPermission(readwrite)) !== 'granted') {
        await mark(version, 'permission', '请在设置中授权原安装目录，授权后将继续更新。');
        return;
      }
      await verifyDirectory(folder, readInstalledMarker);
      await mark(version, 'writing', '正在下载并验证 v' + version + '。');
      const { files, manifest } = await downloadRelease(version);
      const chromeVersion = navigator.userAgent.match(/(?:Headless)?Chrome\/([\d.]+)/)?.[1];
      if (
        manifest.minimum_chrome_version &&
        chromeVersion &&
        new Intl.Collator('en', { numeric: true }).compare(
          chromeVersion,
          manifest.minimum_chrome_version,
        ) < 0
      )
        throw new Error('请先升级 Chrome，再重试此版本。');
      await installFiles(
        folder,
        files,
        current,
        async (oldManifest) => {
          await saveValue('previous-manifest', { version: current, manifest: oldManifest });
          await mark(version, 'switching', '已核验新版文件，正在切换版本。');
        },
        (done, total) => mark(version, 'writing', '已核验 ' + done + ' / ' + total + ' 个文件。'),
      );
      await mark(version, 'switching', '正在重载扩展。');
      chrome.runtime.reload();
    } catch (e) {
      if (e instanceof ReleaseNetworkError) {
        await mark(
          version,
          'queued',
          problem(e) + ' 将自动重试。',
          Math.max(Date.now() + 5 * minute, e.retryAt),
        );
      } else if (
        e instanceof DOMException &&
        (e.name === 'NotAllowedError' || e.name === 'NotFoundError')
      ) {
        await mark(version, 'permission', '请重新选择原安装目录并授权。');
      } else await mark(version, 'failed', problem(e));
    }
  });
}
const report = (e: unknown) => console.warn('Extension update:', problem(e));
export function wakeUpdate() {
  void updateState()
    .then((s) => {
      if (s.pending) return apply();
    })
    .catch(report);
}
export async function guardTask<T>(action: () => Promise<T>) {
  return navigator.locks.request(taskLock, { mode: 'shared', ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error('正在更新扩展，请稍后重试。');
    if ((await updateState()).pending?.stage === 'switching')
      throw new Error('正在切换扩展版本，请稍后重试。');
    return action();
  });
}
async function command(action: string, version?: string) {
  if (action === 'open') {
    void check().catch(report);
    wakeUpdate();
  }
  if (action === 'confirm') {
    await changeState((s) => {
      if (!version || !newer(version, current) || version !== (s.pending?.version ?? s.latest))
        throw new Error('可用版本已改变，请重新核对。');
      confirmUpdate(s, version);
    });
    await chrome.alarms.create(applyAlarm, { periodInMinutes: 1 });
    notify();
    wakeUpdate();
  }
  if (action === 'bound') {
    await changeState((s) => {
      if (s.pending?.stage === 'permission') confirmUpdate(s, s.pending.version);
    });
    notify();
    wakeUpdate();
  }
  const state = await updateState();
  return { state, current, bound: !!(await stored<Folder>('folder')) };
}
export function enableUpdates() {
  const wake = () => {
    void check().catch(report);
    wakeUpdate();
  };
  chrome.runtime.onInstalled.addListener(wake);
  chrome.runtime.onStartup.addListener(wake);
  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === checkAlarm) void check().catch(report);
    if (name === applyAlarm) wakeUpdate();
  });
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (
      msg?.channel !== 'tk-update' ||
      sender.id !== chrome.runtime.id ||
      ![pageURL('panel.html'), pageURL('setup.html')].includes((sender.url ?? '').split(/[?#]/)[0])
    )
      return;
    void command(msg.action, msg.version).then(
      (data) => respond({ ok: true, ...data }),
      (e) => respond({ ok: false, error: problem(e) }),
    );
    return true;
  });
}
