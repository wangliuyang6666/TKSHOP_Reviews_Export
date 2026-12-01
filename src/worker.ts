import {
  ChangedPage,
  invalidFields,
  okendoCsv,
  parseTarget,
  problem,
  reviewClass,
  tiktokId,
  type Job,
  type ReviewPage,
  type Source,
} from './core.ts';
import { inspectImages } from './media.ts';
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

const wait = (time: number) => new Promise<void>((resolve) => setTimeout(resolve, time));
const watch = 'tk-active-task';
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
  return id ? { id, title: (info?.title ?? '').replace(/\s*[-|]\s*TikTok Shop.*$/i, '') || id } : null;
}
async function phase(expected: Job, patch: Partial<Job>) {
  const next = await editJob(expected.id, (job) => {
    assertCurrent(job, expected);
    return { ...job, ...patch };
  });
  tell();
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
    key: readerKey(job),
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
function readerKey(job: Job) {
  return job.id + ':' + job.revision;
}
async function stopReader(job: Job) {
  await chrome.tabs
    .sendMessage(job.tab, { channel: 'tk-page', action: 'stop', key: readerKey(job) })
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
    if (job.phase === 'ready') await chrome.alarms.clear(watch);
  } catch (e) {
    await phase(job, { phase: 'paused', note: problem(e) }).catch(() => {});
  }
}
function runCollection(job: Job) {
  exclusive('collect:' + job.id + ':' + job.revision, () => collect(job));
}
async function blobDocument() {
  const url = chrome.runtime.getURL('offscreen.html');
  if (
    !(
      await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [url],
      })
    ).length
  ) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.BLOBS],
      justification: '为本次导出创建 UTF-8 CSV 下载文件。',
    });
  }
}
async function closeBlob() {
  await chrome.offscreen.closeDocument().catch(() => {});
}
async function settle(job: Job) {
  if (job.phase !== 'downloading') return;
  const hits = await chrome.downloads.search(
    job.downloadId === undefined ? { url: job.blobUrl } : { id: job.downloadId },
  );
  const item = hits.find((i) => i.url === job.blobUrl);
  if (item?.state === 'complete') {
    if (await clearJob(job.id, (j) => j.phase === 'downloading' && j.blobUrl === job.blobUrl)) {
      await closeBlob();
      await chrome.alarms.clear(watch);
      tell('downloaded', {
        count: job.counts.eligible,
        photos: job.exportedPhotos,
        filename: item.filename.split(/[\\/]/).at(-1),
      });
    }
  } else if (item?.state === 'interrupted' || (!item && !running.has('export:' + job.id))) {
    await phase(job, {
      phase: 'ready',
      note: '下载未完成，已保留本次任务，可重新导出。',
      downloadId: undefined,
      blobUrl: undefined,
    }).catch(() => {});
    await closeBlob();
  }
}
async function exportJob(initial: Job) {
  let job = initial;
  try {
    const rows = await allReviews(),
      omit = new Set(job.omit);
    const { resolved, issues } = await inspectImages(rows, omit, fetch, (done, total) =>
      tell('media', { done, total }),
    );
    if (issues.length) {
      await phase(job, {
        phase: 'ready',
        issues,
        note: '部分图片暂时不能下载。可以重试，或为指定评论选择仅导正文。',
      });
      return;
    }
    const csv = okendoCsv(rows, job.target.id, resolved, omit);
    const day = new Date().toLocaleDateString('sv-SE');
    const filename = 'okendo-' + job.target.id + '-' + day + '.csv';
    const exportedPhotos = rows.reduce(
      (total, row) =>
        total + (reviewClass(row) === 'eligible' && !omit.has(row.id) ? row.images.length : 0),
      0,
    );
    await blobDocument();
    const result = await chrome.runtime.sendMessage({
      channel: 'tk-blob',
      action: 'make',
      csv,
      filename,
    });
    if (!result?.url?.startsWith('blob:' + chrome.runtime.getURL('')))
      throw new Error('CSV 下载文件创建失败。');
    job = await phase(job, {
      phase: 'downloading',
      issues: [],
      blobUrl: result.url,
      exportedPhotos,
      note: '',
    });
    const downloadId = await chrome.downloads.download({
      url: result.url,
      filename,
      conflictAction: 'uniquify',
    });
    job = await phase(job, { downloadId });
    await settle(job);
  } catch (e) {
    const latest = await currentJob();
    if (latest?.id === initial.id && ['checking', 'downloading'].includes(latest.phase)) {
      await phase(latest, {
        phase: 'ready',
        note: '导出未完成。' + problem(e),
        downloadId: undefined,
        blobUrl: undefined,
      }).catch(() => {});
      await closeBlob();
    }
  }
}
async function watchJob() {
  const job = await currentJob();
  if (!job) {
    await chrome.alarms.clear(watch);
    return;
  }
  if (job.phase === 'collecting') runCollection(job);
  if (job.phase === 'checking') exclusive('export:' + job.id, () => exportJob(job));
  if (job.phase === 'downloading') await settle(job);
}
const keepWatch = () => chrome.alarms.create(watch, { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === watch) void watchJob();
});
chrome.runtime.onStartup.addListener(() => {
  void keepWatch();
  void watchJob();
});
chrome.runtime.onInstalled.addListener(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  void keepWatch();
});
chrome.downloads.onChanged.addListener((change) => {
  if (change.state)
    void currentJob()
      .then((job) => {
        if (
          job?.phase === 'downloading' &&
          (job.downloadId === undefined || job.downloadId === change.id)
        )
          return settle(job);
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
  id: string;
  target?: string;
  review?: string;
}
async function handle(cmd: Command) {
  if (cmd.action === 'view') {
    const [job, source] = await Promise.all([currentJob(), sourceInTab(cmd.tab)]);
    return { job: job ?? null, source };
  }
  if (cmd.action === 'start') {
    const source = await sourceInTab(cmd.tab);
    if (!source) throw new Error('请打开 TikTok Shop 美国站的商品详情页。');
    const job = await startJob(cmd.tab, source, parseTarget(cmd.target ?? ''));
    await keepWatch();
    runCollection(job);
    tell();
    return {};
  }
  const job = await currentJob();
  if (!job || job.id !== cmd.id) throw new Error('该任务已结束，请重新打开侧栏。');
  switch (cmd.action) {
    case 'invalid': {
      const rows = await allReviews();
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
      await keepWatch();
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
        return { ...current, omit };
      });
      tell();
      break;
    }
    case 'export': {
      if (job.phase !== 'ready' || job.count !== job.total || !job.counts.eligible)
        throw new Error('尚无完整可导出的评论。');
      const next = await phase(job, { phase: 'checking', note: '' });
      await keepWatch();
      exclusive('export:' + job.id, () => exportJob(next));
      break;
    }
    case 'discard':
      if (!(await clearJob(job.id, (j) => ['ready', 'paused', 'collecting'].includes(j.phase))))
        throw new Error('请等待正在进行的导出完成。');
      if (job.phase === 'collecting') await stopReader(job);
      await chrome.alarms.clear(watch);
      tell();
      break;
    default:
      throw new Error('无法识别的操作。');
  }
  return {};
}
chrome.runtime.onMessage.addListener((cmd: Command, sender, respond) => {
  if (
    cmd.channel !== 'tk-panel' ||
    sender.id !== chrome.runtime.id ||
    sender.url?.split(/[?#]/)[0] !== chrome.runtime.getURL('panel.html')
  )
    return;
  void handle(cmd).then(
    (data) => respond({ ok: true, ...data }),
    (e) => respond({ ok: false, error: problem(e) }),
  );
  return true;
});
