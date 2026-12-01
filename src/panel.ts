import { parseTarget, problem, type Job, type Source } from './core.ts';

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const target = el<HTMLInputElement>('target'),
  start = el<HTMLButtonElement>('start');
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
  try {
    const mapped = parseTarget(target.value);
    text('target-info', mapped.shop + ' · 商品 ID ' + mapped.id);
    start.disabled = !currentSource || busy;
  } catch {
    text(
      'target-info',
      target.value.trim()
        ? '需要 admin.shopify.com 的单个商品后台链接。'
        : '打开 Shopify 后台的对应商品，复制地址栏链接。',
    );
    start.disabled = true;
  }
}
function renderIssues(j: Job) {
  const sig = JSON.stringify([j.issues, j.omit]);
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
  el('start-form').hidden = !!job;
  el('task').hidden = !job;
  validate();
  if (!job) {
    issueSignature = '';
    el<HTMLDetailsElement>('invalid-details').open = false;
    el('invalid-list').replaceChildren();
    return;
  }
  const j = job;
  text('shop', j.target.shop);
  text('target-id', '商品 ID ' + j.target.id);
  const names = {
    collecting: '正在采集',
    paused: '采集已暂停',
    ready: '采集完成',
    checking: '正在检查图片',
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
  text('eligible', j.counts.eligible);
  text('ratings-only', j.counts.ratingsOnly);
  text('invalid', j.counts.invalid);
  text('photos', j.counts.photos);
  el('invalid-details').hidden = !j.counts.invalid || j.phase !== 'ready';
  let note = j.note;
  if (j.phase === 'ready' && !j.counts.eligible)
    note = '已完成核对。该商品没有满足 Okendo 必填字段的文字评论。';
  if (j.phase === 'paused' && currentSource?.id !== j.source.id)
    note += ' 请打开商品 ID ' + j.source.id + ' 的详情页。';
  message('task-note', note);
  message('restart-note', j.restartReason ? '从第一页重新核对的原因：' + j.restartReason : '');
  el('resume').hidden = j.phase !== 'paused';
  el<HTMLButtonElement>('resume').disabled = busy || currentSource?.id !== j.source.id;
  el('pause').hidden = j.phase !== 'collecting';
  el('discard').hidden = ['checking', 'downloading'].includes(j.phase);
  el('export').hidden = !['ready', 'checking', 'downloading'].includes(j.phase);
  el<HTMLButtonElement>('export').disabled =
    busy || j.phase !== 'ready' || !j.counts.eligible || j.count !== j.total;
  text(
    'export',
    j.phase === 'checking'
      ? '正在检查图片…'
      : j.phase === 'downloading'
        ? '等待下载完成…'
        : j.issues.length
          ? '重新检查并导出'
          : '导出 Okendo CSV',
  );
  renderIssues(j);
}
async function send(action: string, fields: object = {}) {
  const result = await chrome.runtime.sendMessage({
    channel: 'tk-panel',
    action,
    tab: tabId,
    id: job?.id,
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
    job = state.job;
    currentSource = state.source;
    render();
  } catch (e) {
    if (version === sequence) message('error', problem(e));
  }
}
async function act(action: string, fields: object = {}) {
  if (busy) return;
  busy = true;
  message('error', '');
  message('notice', '');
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
      item.textContent = (row.name || '未显示昵称') + ' · ' + row.id + ' · ' + row.fields.join('、');
      return item;
    });
    el('invalid-list').replaceChildren(...items);
  } catch (error) {
    message('error', problem(error));
  }
};
el('start-form').onsubmit = (e) => {
  e.preventDefault();
  void act('start', { target: target.value });
};
for (const action of ['pause', 'resume', 'export']) el(action).onclick = () => void act(action);
const confirm = el<HTMLDialogElement>('confirm');
el('discard').onclick = () => {
  confirm.returnValue = '';
  confirm.showModal();
};
confirm.onclose = () => {
  if (confirm.returnValue === 'discard') void act('discard');
};
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.channel !== 'tk-ui-event') return;
  if (msg.event === 'downloaded')
    message(
      'notice',
      '已下载 ' +
        msg.count +
        ' 条评论' +
        (typeof msg.photos === 'number' ? '、' + msg.photos + ' 张买家图片' : '') +
        '。' +
        (msg.filename ?? ''),
    );
  if (msg.event === 'media') {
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
