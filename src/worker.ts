import {
  ChangedPage,
  invalidFields,
  parseTarget,
  problem,
  reviewClass,
  tiktokId,
  type Job,
  type Notice,
  type ReviewPage,
  type Source,
} from './core.ts';
import { prepareExport } from './export.ts';
import {
  formats,
  selectReviews,
  validateOptions,
  type ExportOptions,
} from './formats.ts';
import { fail, isMsg, msg, Problem, toMsg, type Msg, type Tone } from './message.ts';
import {
  allReviews,
  assertCurrent,
  clearJob,
  currentJob,
  editJob,
  recordPage,
  startJob,
} from './storage.ts';
import type { PageCommand } from './page.ts';
import { enableUpdates, guardTask, pageURL, wakeUpdate } from './update-runtime.ts';

enableUpdates();

const wait = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, time));
const watch = 'tk-active-task';
const watchName = (job: Job) => watch + ':' + operationKey(job);
const checking = new Map<string, AbortController>();
const running = new Set<string>();
const notice = (tone: Tone, text: Msg): Notice => ({ tone, text });
function tell(event = 'update', data: object = {}) {
  void chrome.runtime.sendMessage({ channel: 'tk-ui-event', event, ...data }).catch(() => {});
}
function exclusive(key: string, action: () => Promise<void>) {
  if (running.has(key)) return;
  running.add(key);
  void action()
    .catch((e) => console.warn('Reviews Exporter', problem(e)))
    .finally(() => running.delete(key));
}
async function sourceInTab(tab: number): Promise<Source | null> {
  if (!Number.isInteger(tab) || tab < 0) return null;
  const info = await chrome.tabs.get(tab).catch(() => null);
  const id = tiktokId(info?.url ?? '');
  return id
    ? { id, title: (info?.title ?? '').replace(/\s*[-|]\s*TikTok Shop.*$/i, '') || id }
    : null;
}
async function phase(expected: Job, patch: Partial<Job>) {
  const next = await editJob(expected.id, (job) => {
    assertCurrent(job, expected);
    return { ...job, ...patch };
  });
  tell();
  if (next.phase === 'ready' || next.phase === 'paused') wakeUpdate();
  return next;
}
async function ensureReader(job: Job) {
  if ((await sourceInTab(job.tab))?.id !== job.source.id)
    throw fail('error.resumeOnOrigin');
  const ping = () =>
    chrome.tabs.sendMessage(job.tab, { channel: 'tk-page', action: 'ping' }).catch(() => null);
  let reader = await ping();
  if (reader && !reader.busy) return;
  // Tabs open before this extension was loaded need one refresh for document_start scripts.
  if (!reader) await chrome.tabs.reload(job.tab);
  const end = Date.now() + 35000;
  while (Date.now() < end) {
    await wait(300);
    reader = await ping();
    if (reader && !reader.busy) return;
  }
  throw fail('error.noReader');
}
async function read(job: Job, index: number, verify = false): Promise<ReviewPage> {
  const cmd: PageCommand = {
    channel: 'tk-page',
    action: 'read',
    key: operationKey(job),
    product: job.source.id,
    index,
    verify,
    expectedTotal: job.total,
  };
  const response = await chrome.tabs.sendMessage(job.tab, cmd).catch(() => {
    throw fail('error.tabGone');
  });
  if (!response?.ok) {
    // The content script reports a key and parameters. Anything else is not trusted as text.
    const error = isMsg(response?.error) ? response.error : msg('error.noValidPage');
    throw response?.changed ? new ChangedPage(error) : new Problem(error);
  }
  return response.page;
}
function operationKey(job: Job) {
  return job.id + ':' + job.revision;
}
async function stopReader(job: Job) {
  await chrome.tabs
    .sendMessage(job.tab, { channel: 'tk-page', action: 'stop', key: operationKey(job) })
    .catch(() => {});
}
async function collect(initial: Job) {
  let job = initial;
  try {
    await ensureReader(job);
    const current = await currentJob();
    if (!current) return;
    assertCurrent(current, job);
    let verify = job.page > 0,
      restart = false,
      rescanned = false;
    while (job.phase === 'collecting') {
      try {
        if (verify) {
          job = await phase(job, {
            notice: notice('info', msg('note.verifying', { page: job.page, count: job.count })),
          });
          const saved = await read(job, job.page, true);
          if (
            saved.total !== job.total ||
            JSON.stringify(saved.reviews.map((r) => r.id)) !== JSON.stringify(job.lastIds)
          ) {
            throw new ChangedPage(msg('error.checkpointChanged', { page: job.page }));
          }
          verify = false;
        }
        const packet = await read(job, restart ? 1 : job.page + 1);
        job = await recordPage(job, packet, restart);
        restart = false;
        tell();
      } catch (e) {
        if (!(e instanceof ChangedPage) || rescanned) throw e;
        verify = false;
        restart = true;
        rescanned = true;
        job = await phase(job, {
          restart: e.msg,
          notice: notice('info', msg('note.restarting')),
        });
      }
    }
    if (job.phase === 'ready') await chrome.alarms.clear(watchName(job));
  } catch (e) {
    await phase(job, { phase: 'paused', notice: notice('warning', toMsg(e)) }).catch(() => {});
    await chrome.alarms.clear(watchName(job));
  }
}
function runCollection(job: Job) {
  exclusive('collect:' + job.id + ':' + job.revision, () => collect(job).finally(wakeUpdate));
}
// Creating or closing the one offscreen document must be serialized. Each Blob belongs to one export.
let blobWork = Promise.resolve();
function withBlob<T>(action: () => Promise<T>) {
  const result = blobWork.then(action);
  blobWork = result.then(
    () => {},
    () => {},
  );
  return result;
}
async function hasBlobDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [pageURL('offscreen.html')],
  });
  return contexts.length > 0;
}
function makeBlob(job: Job, csv: string, filename: string) {
  return withBlob(async () => {
    const active = await currentJob();
    if (!active) throw fail('error.batchCleared');
    assertCurrent(active, job);
    if (!(await hasBlobDocument())) {
      await chrome.offscreen.createDocument({
        url: pageURL('offscreen.html'),
        reasons: [chrome.offscreen.Reason.BLOBS],
        justification: 'Create the UTF-8 CSV file for this export.',
      });
    }
    const result = await chrome.runtime.sendMessage({
      channel: 'tk-blob',
      action: 'make',
      key: operationKey(job),
      csv,
      filename,
    });
    if (
      typeof result?.url !== 'string' ||
      !result.url.startsWith('blob:' + chrome.runtime.getURL(''))
    )
      throw fail('error.blobFailed');
    return result.url as string;
  });
}
function releaseBlob(job: Job) {
  return withBlob(async () => {
    if (!(await hasBlobDocument())) return;
    const state = await chrome.runtime.sendMessage({
      channel: 'tk-blob',
      action: 'release',
      key: operationKey(job),
      url: job.blobUrl,
    });
    if (state?.idle) await chrome.offscreen.closeDocument();
  });
}
const resetExport = {
  issues: [],
  omit: [],
  report: undefined,
  blobUrl: undefined,
  downloadId: undefined,
};
async function finishExport(job: Job, result: Notice) {
  await phase(job, { ...resetExport, phase: 'ready', notice: result });
  await chrome.alarms.clear(watchName(job));
}
async function findDownload(job: Job) {
  if (!job.blobUrl) return;
  const hits = await chrome.downloads.search(
    job.downloadId === undefined ? { url: job.blobUrl } : { id: job.downloadId },
  );
  return hits.find((item) => item.url === job.blobUrl);
}
async function settle(job: Job) {
  if (job.phase !== 'downloading') return;
  const item = await findDownload(job);
  let result: Notice;
  if (item?.state === 'complete') {
    const file = item.filename.split(/[\\/]/).at(-1) ?? '';
    result = { ...notice('success', msg('note.downloaded', { file })), report: job.report };
  } else if (item?.state === 'interrupted' || (!item && !checking.has(operationKey(job)))) {
    result = notice('warning', msg('note.downloadIncomplete'));
  } else return;
  await finishExport(job, result);
  await releaseBlob(job);
}
async function cancelBatch(job: Job) {
  checking.get(operationKey(job))?.abort();
  await chrome.alarms.clear(watchName(job));
  if (job.phase === 'collecting') await stopReader(job);
  if (job.phase === 'downloading') {
    const item = await findDownload(job);
    if (item?.state === 'in_progress') await chrome.downloads.cancel(item.id).catch(() => {});
  }
  if (job.phase === 'checking' || job.phase === 'downloading') await releaseBlob(job);
}
async function exportJob(initial: Job, signal: AbortSignal) {
  let job = initial;
  try {
    const rows = await allReviews(job.id);
    const result = await prepareExport(
      rows,
      job.source,
      job.target,
      job.options,
      new Set(job.omit),
      {
        signal,
        progress: (done, total) => tell('media', { key: operationKey(job), done, total }),
      },
    );
    signal.throwIfAborted();
    if ('issues' in result) {
      await phase(job, {
        phase: 'ready',
        issues: result.issues,
        notice: notice('warning', msg('note.mediaIssues')),
      });
      await chrome.alarms.clear(watchName(job));
      return;
    }
    if (!result.csv) {
      await finishExport(job, {
        ...notice('warning', msg('note.noMatches')),
        report: result.report,
      });
      return;
    }
    const id = formats[job.options.format].needsTarget ? job.target!.id : job.source.id;
    const filename =
      [job.options.format, id, new Date().toLocaleDateString('sv-SE')].join('-') + '.csv';
    const url = await makeBlob(job, result.csv, filename);
    job = await phase(job, {
      phase: 'downloading',
      issues: [],
      blobUrl: url,
      report: result.report,
      notice: undefined,
    });
    signal.throwIfAborted();
    const downloadId = await chrome.downloads.download({
      url,
      filename,
      conflictAction: 'uniquify',
    });
    try {
      job = await phase(job, { downloadId });
    } catch (e) {
      // A clear/replace or the completion event can win the race with the download callback.
      await chrome.downloads.cancel(downloadId).catch(() => {});
      throw e;
    }
    await settle(job);
  } catch (e) {
    // Only the matching batch, revision and phase can be returned to ready.
    await finishExport(job, notice('error', msg('note.exportFailed', { cause: toMsg(e) }))).catch(
      () => {},
    );
    await releaseBlob(job).catch(() => {});
  }
}
function runExport(job: Job) {
  const key = operationKey(job);
  if (checking.has(key)) return;
  const controller = new AbortController();
  checking.set(key, controller);
  void exportJob(job, controller.signal).finally(() => checking.delete(key));
}
const keepWatch = (job: Job) => chrome.alarms.create(watchName(job), { periodInMinutes: 0.5 });
async function watchJob(alarm?: string) {
  const job = await currentJob();
  if (
    !job ||
    (alarm && alarm !== watchName(job)) ||
    job.phase === 'ready' ||
    job.phase === 'paused'
  ) {
    if (alarm) await chrome.alarms.clear(alarm);
    return;
  }
  if (!alarm) await keepWatch(job);
  if (job.phase === 'collecting') runCollection(job);
  if (job.phase === 'checking') runExport(job);
  if (job.phase === 'downloading') await settle(job);
}
chrome.alarms.onAlarm.addListener(({ name }) => {
  if (name.startsWith(watch + ':')) void watchJob(name).catch(() => {});
});
chrome.runtime.onStartup.addListener(() => void watchJob().catch(() => {}));
chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  void chrome.alarms.clear(watch);
  void watchJob().catch(() => {});
});
chrome.downloads.onChanged.addListener((change) => {
  if (!change.state || change.state.current === 'in_progress') return;
  void currentJob()
    .then(async (job) => {
      if (
        job?.phase === 'downloading' &&
        (job.downloadId === undefined || job.downloadId === change.id)
      )
        await settle(job);
    })
    .catch(() => {});
});
chrome.tabs.onRemoved.addListener((id) => {
  void currentJob()
    .then((job) => {
      if (job?.tab === id && job.phase === 'collecting')
        return phase(job, {
          phase: 'paused',
          revision: job.revision + 1,
          notice: notice('warning', msg('note.tabClosed')),
        });
    })
    .catch(() => {});
});

interface Command {
  channel: string;
  action: string;
  tab: number;
  id?: string;
  sourceId?: string;
  revision?: number;
  options?: ExportOptions;
  target?: string;
  review?: string;
}
async function handle(cmd: Command) {
  if (cmd.action === 'view') {
    const [job, source] = await Promise.all([currentJob(), sourceInTab(cmd.tab)]);
    let preview;
    if (job?.phase === 'ready') {
      const selected = selectReviews(await allReviews(job.id), job.options);
      preview = {
        count: selected.rows.length,
        filtered: selected.filtered,
        skipped: selected.skipped,
      };
    }
    return { job: job ?? null, source, preview };
  }
  if (cmd.action === 'start') {
    const source = await sourceInTab(cmd.tab);
    if (!source || source.id !== cmd.sourceId) throw fail('error.sourceChanged');
    const { job, previous } = await startJob(cmd.tab, source, cmd.id);
    try {
      if (previous) await cancelBatch(previous);
    } finally {
      await keepWatch(job);
      runCollection(job);
      tell();
    }
    return {};
  }
  const job = await currentJob();
  if (!job || job.id !== cmd.id) throw fail('error.jobEnded');
  if (cmd.action !== 'discard' && job.revision !== cmd.revision)
    throw fail('error.staleRevision');
  switch (cmd.action) {
    case 'configure': {
      if (job.phase !== 'ready') throw fail('error.busy');
      const options = validateOptions(cmd.options);
      await phase(job, { ...resetExport, options, revision: job.revision + 1, notice: undefined });
      break;
    }
    case 'invalid': {
      const rows = await allReviews(job.id);
      const entries = rows
        .filter((r) => reviewClass(r) === 'invalid')
        .map((r) => ({
          id: r.id,
          name: r.name,
          fields: r.body.trim() ? invalidFields(r) : [...invalidFields(r), 'body' as const],
        }));
      return { entries };
    }
    case 'pause':
      if (job.phase === 'collecting') {
        await phase(job, {
          phase: 'paused',
          revision: job.revision + 1,
          notice: notice('info', msg('note.paused')),
        });
        await stopReader(job);
        await chrome.alarms.clear(watchName(job));
      }
      break;
    case 'resume': {
      if (job.phase !== 'paused') break;
      if ((await sourceInTab(cmd.tab))?.id !== job.source.id)
        throw fail('error.openSourceProduct');
      const next = await phase(job, {
        phase: 'collecting',
        revision: job.revision + 1,
        tab: cmd.tab,
        notice: undefined,
      });
      await keepWatch(next);
      runCollection(next);
      break;
    }
    case 'omit': {
      if (job.phase !== 'ready' || !job.issues.some((r) => r.id === cmd.review))
        throw fail('error.checkImagesFirst');
      const id = cmd.review!;
      await editJob(job.id, (current) => {
        assertCurrent(current, job);
        const omit = current.omit.includes(id)
          ? current.omit.filter((x) => x !== id)
          : [...current.omit, id];
        return { ...current, revision: current.revision + 1, omit };
      });
      tell();
      break;
    }
    case 'export': {
      if (job.phase !== 'ready' || job.count !== job.total) throw fail('error.collectFirst');
      const target = formats[job.options.format].needsTarget
        ? parseTarget(cmd.target ?? '')
        : job.target;
      const sameTarget = target?.shop === job.target?.shop && target?.id === job.target?.id;
      const next = await phase(job, {
        phase: 'checking',
        revision: job.revision + 1,
        target,
        notice: undefined,
        issues: [],
        omit: sameTarget && job.issues.length ? job.omit : [],
      });
      await keepWatch(next);
      runExport(next);
      break;
    }
    case 'discard': {
      const removed = await clearJob(job.id);
      try {
        await cancelBatch(removed);
      } finally {
        tell();
        wakeUpdate();
      }
      break;
    }
    default:
      throw fail('error.unknownAction');
  }
  return {};
}
chrome.runtime.onMessage.addListener((cmd: Command, sender, respond) => {
  if (
    cmd.channel !== 'tk-panel' ||
    sender.id !== chrome.runtime.id ||
    sender.url?.split(/[?#]/)[0] !== pageURL('panel.html')
  )
    return;
  const result = ['start', 'resume', 'export'].includes(cmd.action)
    ? guardTask(() => handle(cmd)) : handle(cmd);
  void result.then(
    (data) => respond({ ok: true, ...data }),
    (e) => respond({ ok: false, error: toMsg(e) }),
  );
  return true;
});
