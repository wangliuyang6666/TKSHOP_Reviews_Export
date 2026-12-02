import {
  ChangedPage,
  invalidFields,
  parseTarget,
  problem,
  reviewClass,
  tiktokId,
  type Job,
  type ReviewPage,
  type Source,
} from './core.ts';
import { prepareExport } from './export.ts';
import {
  formats,
  selectReviews,
  skipSummary,
  validateOptions,
  type ExportOptions,
  type ExportReport,
} from './formats.ts';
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
    throw new Error('请在原商品页完成登录或验证，再点击继续。');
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
  throw new Error('未能连接商品页，请刷新并确认商品和评论可见。');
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
    throw new Error('商品页已关闭、刷新或离开，请在原商品页继续。');
  });
  if (!response?.ok) {
    if (response?.changed) throw new ChangedPage(response.error);
    throw new Error(response?.error || '没有收到有效的评论页。');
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
            note: '正在定位并核对第 ' + job.page + ' 页，已保存 ' + job.count + ' 条评论。',
          });
          const saved = await read(job, job.page, true);
          if (
            saved.total !== job.total ||
            JSON.stringify(saved.reviews.map((r) => r.id)) !== JSON.stringify(job.lastIds)
          ) {
            throw new ChangedPage('第 ' + job.page + ' 页的评论标识或总数与保存时不同。');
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
        job = await phase(job, { restartReason: e.message, note: '正在从第一页重新核对。' });
      }
    }
    if (job.phase === 'ready') await chrome.alarms.clear(watchName(job));
  } catch (e) {
    await phase(job, { phase: 'paused', note: problem(e) }).catch(() => {});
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
    if (!active) throw new Error('这批评论已被清除。');
    assertCurrent(active, job);
    if (!(await hasBlobDocument())) {
      await chrome.offscreen.createDocument({
        url: pageURL('offscreen.html'),
        reasons: [chrome.offscreen.Reason.BLOBS],
        justification: '为本次导出创建 UTF-8 CSV 下载文件。',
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
      throw new Error('CSV 下载文件创建失败。');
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
async function finishExport(job: Job, note: string) {
  await phase(job, { ...resetExport, phase: 'ready', note });
  await chrome.alarms.clear(watchName(job));
}
function reportText(report: ExportReport) {
  const totalSkipped = Object.values(report.skipped).reduce((sum, count) => sum + count, 0);
  const reasons = skipSummary(report.skipped);
  return (
    'CSV 写入 ' +
    report.count +
    ' 条评论、' +
    report.photos +
    ' 个图片链接。跳过 ' +
    totalSkipped +
    ' 条' +
    (reasons ? '（' + reasons + '）' : '') +
    '。'
  );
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
  let note: string;
  if (item?.state === 'complete') {
    note = '已下载 ' + (item.filename.split(/[\\/]/).at(-1) ?? '') + '。' + reportText(job.report!);
  } else if (item?.state === 'interrupted' || (!item && !checking.has(operationKey(job)))) {
    note = '下载未完成，已保留本次采集，可重新导出。';
  } else return;
  await finishExport(job, note);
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
        note: '部分图片暂时不能读取。可重试，或为指定评论选择仅导正文。',
      });
      await chrome.alarms.clear(watchName(job));
      return;
    }
    if (!result.csv) {
      await finishExport(job, '没有符合条件的评论。' + reportText(result.report));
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
      note: '',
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
    await finishExport(job, '导出未完成。' + problem(e)).catch(() => {});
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
          note: '商品页已关闭。重新打开相同商品后可以继续。',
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
    if (!source || source.id !== cmd.sourceId) throw new Error('当前来源商品已改变，请重新核对。');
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
  if (!job || job.id !== cmd.id) throw new Error('该任务已结束，请重新打开侧栏。');
  if (cmd.action !== 'discard' && job.revision !== cmd.revision)
    throw new Error('导出设置或任务状态已变更。');
  switch (cmd.action) {
    case 'configure': {
      if (job.phase !== 'ready') throw new Error('请等待当前操作完成。');
      const options = validateOptions(cmd.options);
      await phase(job, { ...resetExport, options, revision: job.revision + 1, note: '' });
      break;
    }
    case 'invalid': {
      const rows = await allReviews(job.id);
      const entries = rows
        .filter((r) => reviewClass(r) === 'invalid')
        .map((r) => ({
          id: r.id,
          name: r.name,
          fields: r.body.trim() ? invalidFields(r) : [...invalidFields(r), '正文'],
        }));
      return { entries };
    }
    case 'pause':
      if (job.phase === 'collecting') {
        await phase(job, {
          phase: 'paused',
          revision: job.revision + 1,
          note: '已暂停，可以在原商品页继续。',
        });
        await stopReader(job);
        await chrome.alarms.clear(watchName(job));
      }
      break;
    case 'resume': {
      if (job.phase !== 'paused') break;
      if ((await sourceInTab(cmd.tab))?.id !== job.source.id)
        throw new Error('请打开本任务对应的 TikTok 商品后继续。');
      const next = await phase(job, {
        phase: 'collecting',
        revision: job.revision + 1,
        tab: cmd.tab,
        note: '',
      });
      await keepWatch(next);
      runCollection(next);
      break;
    }
    case 'omit': {
      if (job.phase !== 'ready' || !job.issues.some((r) => r.id === cmd.review))
        throw new Error('请先检查该条评论的图片。');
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
      if (job.phase !== 'ready' || job.count !== job.total) throw new Error('请先完成采集。');
      const target = formats[job.options.format].needsTarget
        ? parseTarget(cmd.target ?? '')
        : job.target;
      const sameTarget = target?.shop === job.target?.shop && target?.id === job.target?.id;
      const next = await phase(job, {
        phase: 'checking',
        revision: job.revision + 1,
        target,
        note: '',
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
      throw new Error('无法识别的操作。');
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
    (e) => respond({ ok: false, error: problem(e) }),
  );
  return true;
});
