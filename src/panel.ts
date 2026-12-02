import './update-ui.ts';
import { parseTarget, problem, type Job, type Source } from './core.ts';

import { formats, skipSummary, type ExportFormat, type ExportReport } from './formats.ts';

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const target = el<HTMLInputElement>('target');
const moderationSettings = el<HTMLAnchorElement>('moderation-settings');
const formatSelect = el<HTMLSelectElement>('format');
const photosOnly = el<HTMLInputElement>('photos-only');
const allStars = el<HTMLInputElement>('all-stars');
const starInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="rating"]')];
for (const [id, format] of Object.entries(formats)) formatSelect.add(new Option(format.label, id));
let preview: Omit<ExportReport, 'photos'> | undefined;
let confirmedBatch: string | undefined;
let job: Job | null = null,
  currentSource: Source | null = null,
  tabId = -1,
  busy = false,
  issueSignature = '',
  sequence = 0;
function message(id: string, value: string) {
  const node = el(id);
  node.textContent = value;
  node.hidden = !value;
}
function text(id: string, value: string | number) {
  el(id).textContent = String(value);
}
function validate() {
  if (!job) return;
  const format = formats[job.options.format];
  let validTarget = true;
  target.disabled = !format.needsTarget;
  target.required = format.needsTarget;
  el('target-block').hidden = !format.needsTarget;
  moderationSettings.hidden = true;
  moderationSettings.removeAttribute('href');
  if (format.needsTarget) {
    try {
      const mapped = parseTarget(target.value);
      text('target-info', mapped.shop + ' · 商品 ID ' + mapped.id);
      if (format.settingsUrl) {
        moderationSettings.href = format.settingsUrl(mapped);
        moderationSettings.hidden = false;
      }
    } catch {
      validTarget = false;
      text(
        'target-info',
        target.value.trim()
          ? '需要 admin.shopify.com 的单个商品后台链接。'
          : '打开 Shopify 后台的对应商品，复制地址栏链接。',
      );
    }
  }
  el<HTMLButtonElement>('export').disabled =
    busy || job.phase !== 'ready' || job.count !== job.total || !preview?.count || !validTarget;
}
function renderIssues(j: Job) {
  const sig = JSON.stringify([j.id, j.phase, j.issues, j.omit]);
  if (sig === issueSignature) return;
  issueSignature = sig;
  el('issues-box').hidden = !j.issues.length;
  const list = el('issues');
  list.replaceChildren();
  for (const issue of j.issues) {
    const row = document.createElement('div'),
      heading = document.createElement('strong'),
      detail = document.createElement('p');
    row.className = 'issue';
    heading.textContent = issue.name + ' · ' + issue.date;
    detail.textContent = '图片 ' + issue.images.join('、') + ' · ' + issue.reason;
    const label = document.createElement('label'),
      input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = j.omit.includes(issue.id);
    input.disabled = j.phase !== 'ready';
    input.onchange = () => void act('omit', { review: issue.id });
    label.append(input, '该条仅导正文');
    row.append(heading, detail, label);
    list.append(row);
  }
}
function render() {
  const source = job?.source ?? currentSource;
  text('source-title', source?.title ?? '请打开 TikTok Shop 美国站商品页');
  text('source-id', source ? '商品 ID ' + source.id : '');
  const replacing = !!job && !!currentSource && currentSource.id !== job.source.id;
  el('start-form').hidden = !!job && !replacing;
  el<HTMLButtonElement>('start').disabled = !currentSource || busy;
  text('start', replacing ? '开始采集当前商品并替换本批' : '开始采集');
  message(
    'replace-info',
    replacing ? '当前标签页商品：' + currentSource!.title + ' · ' + currentSource!.id : '',
  );
  el('task').hidden = !job;
  if (!job) {
    issueSignature = '';
    el<HTMLDetailsElement>('invalid-details').open = false;
    el('invalid-list').replaceChildren();
    return;
  }
  const j = job;
  const format = formats[j.options.format];
  formatSelect.value = j.options.format;
  message('format-note', format.importNote ?? '');
  allStars.checked = !j.options.ratings.length;
  for (const input of starInputs) input.checked = j.options.ratings.includes(Number(input.value));
  photosOnly.checked = j.options.photosOnly;
  const names = {
    collecting: '正在采集',
    paused: '采集已暂停',
    ready: '采集完成',
    checking: format.media ? '正在检查图片' : '正在生成 CSV',
    downloading: '正在下载',
  };
  text('phase', names[j.phase]);
  text('page-no', j.page ? '已核对 ' + j.page + ' 页' : '等待第一页');
  const meter = el<HTMLProgressElement>('meter');
  if (j.total === null) meter.removeAttribute('value');
  else {
    meter.max = Math.max(1, j.total);
    meter.value = j.total === 0 ? 1 : j.count;
  }
  text(
    'progress-label',
    j.total === null ? '等待商品页返回完整评论。' : '已采集 ' + j.count + ' / ' + j.total + ' 条',
  );
  message('source-photos', j.page ? '共采集 ' + j.counts.photos + ' 张买家图片' : '');
  const complete = ['ready', 'checking', 'downloading'].includes(j.phase);
  el('export-form').hidden = !complete;
  el<HTMLFieldSetElement>('settings').disabled = busy || j.phase !== 'ready';
  el('preview').hidden = !preview;
  if (preview) {
    text(
      'matches',
      '预计导出 ' + preview.count + ' 条评论' + (preview.count ? '' : '，请调整筛选条件或格式'),
    );
    const details = skipSummary(preview.skipped);
    message(
      'skipped',
      [preview.filtered ? '筛选排除 ' + preview.filtered + ' 条' : '', details]
        .filter(Boolean)
        .join('。'),
    );
  }
  el('invalid-details').hidden =
    j.options.format !== 'okendo' || !j.counts.invalid || j.phase !== 'ready';
  let note = j.note;
  if (j.phase === 'paused' && currentSource?.id !== j.source.id)
    note += ' 请打开商品 ID ' + j.source.id + ' 的详情页。';
  el('task-note').classList.toggle('success', note.startsWith('已下载'));
  message('task-note', note);
  message('restart-note', j.restartReason ? '从第一页重新核对的原因：' + j.restartReason : '');
  el('resume').hidden = j.phase !== 'paused';
  el<HTMLButtonElement>('resume').disabled = busy || currentSource?.id !== j.source.id;
  el('pause').hidden = j.phase !== 'collecting';
  el<HTMLButtonElement>('discard').disabled = busy;
  text(
    'export',
    j.phase === 'checking'
      ? names.checking + '…'
      : j.phase === 'downloading'
        ? '等待下载完成…'
        : j.issues.length
          ? '重新检查并导出'
          : '导出' + (j.options.format === 'generic' ? '' : ' ') + format.label,
  );
  validate();
  renderIssues(j);
}
async function send(action: string, fields: object = {}) {
  const result = await chrome.runtime.sendMessage({
    channel: 'tk-panel',
    action,
    tab: tabId,
    id: job?.id,
    revision: job?.revision,
    ...fields,
  });
  if (!result?.ok) throw new Error(result?.error ?? '扩展后台没有响应，请重新打开侧栏。');
  return result;
}
async function refresh() {
  const version = ++sequence;
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (version !== sequence) return;
    tabId = tabs[0]?.id ?? -1;
    const state = await send('view');
    if (version !== sequence) return;
    if (job?.id !== state.job?.id) {
      const mapping = state.job?.target;
      target.value = mapping
        ? 'https://admin.shopify.com/store/' + mapping.shop + '/products/' + mapping.id
        : '';
      el<HTMLDetailsElement>('invalid-details').open = false;
      el('invalid-list').replaceChildren();
      message('error', '');
    }
    job = state.job;
    currentSource = state.source;
    preview = state.preview;
    render();
  } catch (e) {
    if (version === sequence) message('error', problem(e));
  }
}
async function act(action: string, fields: object = {}) {
  if (busy) return;
  busy = true;
  message('error', '');
  render();
  try {
    await send(action, fields);
  } catch (e) {
    message('error', problem(e));
  } finally {
    busy = false;
    await refresh();
  }
}
target.addEventListener('input', validate);
el<HTMLDetailsElement>('invalid-details').ontoggle = async (e) => {
  if (!(e.currentTarget as HTMLDetailsElement).open || !job) return;
  const id = job.id;
  try {
    const { entries } = await send('invalid');
    if (job?.id !== id) return;
    const items = entries.map((row: { id: string; name: string; fields: string[] }) => {
      const item = document.createElement('li');
      item.textContent =
        (row.name || '未显示昵称') + ' · ' + row.id + ' · ' + row.fields.join('、');
      return item;
    });
    el('invalid-list').replaceChildren(...items);
  } catch (error) {
    message('error', problem(error));
  }
};
el('start-form').onsubmit = (event) => {
  event.preventDefault();
  void act('start', { sourceId: currentSource?.id });
};
el('export-form').onsubmit = (event) => {
  event.preventDefault();
  void act('export', { target: target.value });
};
function configure() {
  const ratings = starInputs.filter((input) => input.checked).map((input) => Number(input.value));
  void act('configure', {
    options: {
      format: formatSelect.value as ExportFormat,
      ratings,
      photosOnly: photosOnly.checked,
    },
  });
}
allStars.onchange = () => {
  for (const input of starInputs) input.checked = false;
  configure();
};
for (const input of [...starInputs, photosOnly, formatSelect]) input.onchange = configure;
for (const action of ['pause', 'resume']) el(action).onclick = () => void act(action);
const confirm = el<HTMLDialogElement>('confirm');
el('discard').onclick = () => {
  confirmedBatch = job?.id;
  confirm.returnValue = '';
  confirm.showModal();
};
confirm.querySelector('form')!.onsubmit = (event) => {
  event.preventDefault();
  const choice = (event.submitter as HTMLButtonElement | null)?.value;
  confirm.close(choice);
  if (choice === 'discard' && confirmedBatch === job?.id) void act('discard');
};
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.channel !== 'tk-ui-event') return;
  if (msg.event === 'media') {
    if (job?.phase === 'checking' && msg.key === job.id + ':' + job.revision)
      text('progress-label', '已检查 ' + msg.done + ' / ' + msg.total + ' 个图片地址');
    return;
  }
  void refresh();
});
chrome.tabs.onActivated.addListener(() => void refresh());
chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === tabId && (change.url || change.status === 'complete')) void refresh();
});
void refresh();
