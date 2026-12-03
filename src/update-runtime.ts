import { currentJob } from './storage.ts';
import { problem } from './core.ts';
import { fail, msg, toMsg, type Msg } from './message.ts';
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
        delete s.checkProblem;
      });
    } catch (e) {
      await changeState((s) => {
        s.failures = Math.min(8, (s.failures ?? 0) + 1);
        s.nextCheck = Math.max(
          Date.now() + Math.min(360, 5 * 2 ** (s.failures - 1)) * minute,
          e instanceof ReleaseNetworkError ? e.retryAt : 0,
        );
        delete s.checkError;
        s.checkProblem = msg('update.note.checkFailed', { cause: toMsg(e) });
      });
    }
    await chrome.alarms.create(checkAlarm, { when: (await updateState()).nextCheck! });
    await present();
  });
}
async function mark(version: string, stage: Pending['stage'], notice: Msg, retryAt?: number) {
  await changeState((s) => {
    if (s.pending?.version === version) s.pending = { version, stage, notice, retryAt };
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
        if (reason.key !== pending.notice?.key) await mark(version, 'queued', reason);
        return;
      }
      const folder = await stored<Folder>('folder');
      if (!folder || (await folder.queryPermission(readwrite)) !== 'granted') {
        await mark(version, 'permission', msg('update.note.needsFolder'));
        return;
      }
      await verifyDirectory(folder, readInstalledMarker);
      await mark(version, 'writing', msg('update.note.downloading', { version }));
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
        throw fail('update.error.chromeTooOld');
      await installFiles(
        folder,
        files,
        current,
        async (oldManifest) => {
          await saveValue('previous-manifest', { version: current, manifest: oldManifest });
          await mark(version, 'switching', msg('update.note.switching'));
        },
        (done, total) => mark(version, 'writing', msg('update.note.verified', { done, total })),
      );
      await mark(version, 'switching', msg('update.note.reloading'));
      chrome.runtime.reload();
    } catch (e) {
      if (e instanceof ReleaseNetworkError) {
        await mark(
          version,
          'queued',
          msg('update.note.willRetry', { cause: e.msg }),
          Math.max(Date.now() + 5 * minute, e.retryAt),
        );
      } else if (
        e instanceof DOMException &&
        (e.name === 'NotAllowedError' || e.name === 'NotFoundError')
      ) {
        await mark(version, 'permission', msg('update.note.reselectFolder'));
      } else await mark(version, 'failed', toMsg(e));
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
    if (!lock) throw fail('update.error.updating');
    if ((await updateState()).pending?.stage === 'switching') throw fail('update.error.switching');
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
        throw fail('update.error.versionChanged');
      confirmUpdate(s, version);
    });
    await chrome.alarms.create(applyAlarm, { periodInMinutes: 1 });
    notify();
    wakeUpdate();
  }
  // The user has read "updated to vX". Stop showing it.
  if (action === 'ack') {
    await changeState((s) => {
      delete s.installed;
    });
    notify();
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
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    wake();
    // Ask for the install folder while the person still has it in front of them: they chose
    // it in Chrome's "Load unpacked" dialog a moment ago.
    if (reason === 'install') void chrome.tabs.create({ url: pageURL('setup.html') });
  });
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
      (e) => respond({ ok: false, error: toMsg(e) }),
    );
    return true;
  });
}
