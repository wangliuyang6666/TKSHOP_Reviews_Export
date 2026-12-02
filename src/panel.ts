import { initUpdateUi } from './update-ui.ts';
import { parseTarget, type Job, type Source } from './core.ts';
import { formats, type ExportFormat, type ExportReport } from './formats.ts';
import { isMsg, msg, Problem, toMsg, type MessageKey, type Msg } from './message.ts';
import type { LanguagePreference } from './i18n/index.ts';
import { fieldList, noticeText, skipSummary } from './i18n/describe.ts';
import {
  currentLocale,
  initPageLocale,
  languagePreference,
  onLocaleChange,
  setLanguage,
  show,
  t,
} from './i18n/dom.ts';

function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const target = el<HTMLInputElement>('target');
const moderationSettings = el<HTMLAnchorElement>('moderation-settings');
const formatSelect = el<HTMLSelectElement>('format');
const photosOnly = el<HTMLInputElement>('photos-only');
const allStars = el<HTMLInputElement>('all-stars');
const language = el<HTMLSelectElement>('language');
const starInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="rating"]')];
for (const id of Object.keys(formats)) formatSelect.add(new Option('', id));
let preview: Omit<ExportReport, 'photos'> | undefined;
let confirmedBatch: string | undefined;
let job: Job | null = null,
  currentSource: Source | null = null,
  tabId = -1,
  busy = false,
  issueSignature = '',
  failure: Msg | null = null,
  media: { key: string; done: number; total: number } | null = null,
  invalidEntries: { id: string; name: string; fields: string[] }[] = [],
  sequence = 0;
function message(id: string, value: string, key?: MessageKey, tone?: string) {
  const node = el(id);
  node.textContent = value;
  node.hidden = !value;
  // Tests and styles read these instead of matching the wording.
  if (value && key) node.dataset.msg = key;
  else delete node.dataset.msg;
  if (value && tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}
function text(id: string, value: string | number) {
  el(id).textContent = String(value);
}
function fault(e: unknown | null) {
  failure = e === null ? null : toMsg(e);
  message('error', failure ? show(failure) : '', failure?.key);
}
const phaseKeys = {
  collecting: 'phase.collecting',
  paused: 'phase.paused',
  ready: 'phase.ready',
  downloading: 'phase.downloading',
} as const satisfies Partial<Record<Job['phase'], MessageKey>>;
function phaseName(j: Job) {
  if (j.phase !== 'checking') return t(phaseKeys[j.phase]);
  return t(formats[j.options.format].media ? 'phase.checkingMedia' : 'phase.checkingCsv');
}
// Text that does not depend on the task but needs parameters or comes from a registry.
function labelControls() {
  for (const option of formatSelect.options)
    option.text = t(formats[option.value as ExportFormat].label);
  for (const input of starInputs)
    input.nextElementSibling!.textContent = t('export.star', { stars: Number(input.value) });
  language.value = languagePreference();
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
      text('target-info', t('target.mapped', mapped));
      if (format.settingsUrl) {
        moderationSettings.href = format.settingsUrl(mapped);
        moderationSettings.hidden = false;
      }
    } catch {
      validTarget = false;
      text('target-info', t(target.value.trim() ? 'target.invalid' : 'target.empty'));
    }
  }
  el<HTMLButtonElement>('export').disabled =
    busy || job.phase !== 'ready' || job.count !== job.total || !preview?.count || !validTarget;
}
function renderIssues(j: Job) {
  const sig = JSON.stringify([j.id, j.phase, j.issues, j.omit, currentLocale()]);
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
    heading.textContent = t('issue.heading', { name: issue.name, date: issue.date });
    detail.textContent = t('issue.detail', {
      images: issue.images.join(t('list.separator')),
      reason: issue.cause ? show(issue.cause) : issue.reason,
    });
    const label = document.createElement('label'),
      input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = j.omit.includes(issue.id);
    input.disabled = j.phase !== 'ready';
    input.onchange = () => void act('omit', { review: issue.id });
    label.append(input, t('issue.textOnly'));
    row.append(heading, detail, label);
    list.append(row);
  }
}
function renderInvalid() {
  el('invalid-list').replaceChildren(
    ...invalidEntries.map((row) => {
      const item = document.createElement('li');
      item.textContent = t('invalid.item', {
        name: row.name || t('invalid.noName'),
        id: row.id,
        fields: fieldList(currentLocale(), row.fields),
      });
      return item;
    }),
  );
}
function forgetInvalid() {
  invalidEntries = [];
  el<HTMLDetailsElement>('invalid-details').open = false;
  renderInvalid();
}
function render() {
  const locale = currentLocale();
  const source = job?.source ?? currentSource;
  text('source-title', source?.title ?? t('source.none'));
  text('source-id', source ? t('source.id', { id: source.id }) : '');
  const replacing = !!job && !!currentSource && currentSource.id !== job.source.id;
  el('start-form').hidden = !!job && !replacing;
  el<HTMLButtonElement>('start').disabled = !currentSource || busy;
  text('start', t(replacing ? 'start.replace' : 'start.button'));
  message('replace-info', replacing ? t('start.replaceInfo', currentSource!) : '');
  el('task').hidden = !job;
  if (!job) {
    issueSignature = '';
    forgetInvalid();
    return;
  }
  const j = job;
  const format = formats[j.options.format];
  formatSelect.value = j.options.format;
  message('format-note', format.importNote ? t(format.importNote) : '');
  allStars.checked = !j.options.ratings.length;
  for (const input of starInputs) input.checked = j.options.ratings.includes(Number(input.value));
  photosOnly.checked = j.options.photosOnly;
  const phase = el('phase');
  phase.textContent = phaseName(j);
  phase.dataset.phase = j.phase;
  text('page-no', j.page ? t('progress.pages', { page: j.page }) : t('progress.firstPage'));
  const meter = el<HTMLProgressElement>('meter');
  if (j.total === null) meter.removeAttribute('value');
  else {
    meter.max = Math.max(1, j.total);
    meter.value = j.total === 0 ? 1 : j.count;
  }
  const checked = j.phase === 'checking' && media?.key === j.id + ':' + j.revision ? media : null;
  text(
    'progress-label',
    checked
      ? t('progress.media', checked)
      : j.total === null
        ? t('progress.waiting')
        : t('progress.collected', { count: j.count, total: j.total }),
  );
  message('source-photos', j.page ? t('progress.photos', { photos: j.counts.photos }) : '');
  const complete = ['ready', 'checking', 'downloading'].includes(j.phase);
  el('export-form').hidden = !complete;
  el<HTMLFieldSetElement>('settings').disabled = busy || j.phase !== 'ready';
  el('preview').hidden = !preview;
  if (preview) {
    text('matches', t('preview.count', { count: preview.count }));
    message(
      'skipped',
      t('preview.details', {
        filtered: preview.filtered ? t('preview.filtered', { count: preview.filtered }) : '',
        skipped: skipSummary(locale, preview.skipped),
      }),
    );
  }
  el('invalid-details').hidden =
    j.options.format !== 'okendo' || !j.counts.invalid || j.phase !== 'ready';
  let note = j.notice ? noticeText(locale, j.notice) : '';
  if (j.phase === 'paused' && currentSource?.id !== j.source.id)
  {
    const hint = t('note.openProduct', { id: j.source.id });
    note = note ? t('sentence.pair', { first: note, second: hint }) : hint;
  }
  const tone = j.notice?.tone ?? 'info';
  message('task-note', note, j.notice?.text.key, tone);
  el('task-note').classList.toggle('success', tone === 'success');
  message(
    'restart-note',
    j.restart ? t('note.restartReason', { reason: show(j.restart) }) : '',
    j.restart?.key,
  );
  el('resume').hidden = j.phase !== 'paused';
  el<HTMLButtonElement>('resume').disabled = busy || currentSource?.id !== j.source.id;
  el('pause').hidden = j.phase !== 'collecting';
  el<HTMLButtonElement>('discard').disabled = busy;
  text(
    'export',
    j.phase === 'checking'
      ? t('export.working', { phase: phaseName(j) })
      : j.phase === 'downloading'
        ? t('export.waitingDownload')
        : j.issues.length
          ? t('export.recheck')
          : t('export.submit', { format: t(format.label) }),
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
  if (!result?.ok)
    throw new Problem(isMsg(result?.error) ? result.error : msg('error.noBackground'));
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
      forgetInvalid();
      fault(null);
    }
    job = state.job;
    currentSource = state.source;
    preview = state.preview;
    render();
  } catch (e) {
    if (version === sequence) fault(e);
  }
}
async function act(action: string, fields: object = {}) {
  if (busy) return;
  busy = true;
  fault(null);
  render();
  try {
    await send(action, fields);
  } catch (e) {
    fault(e);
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
    invalidEntries = entries;
    renderInvalid();
  } catch (error) {
    fault(error);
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
language.onchange = () => void setLanguage(language.value as LanguagePreference).catch(fault);
function relabel() {
  labelControls();
  message('error', failure ? show(failure) : '', failure?.key);
  renderInvalid();
  render();
}
chrome.runtime.onMessage.addListener((event) => {
  if (event.channel !== 'tk-ui-event') return;
  if (event.event === 'media') {
    media = { key: event.key, done: event.done, total: event.total };
    if (job) render();
    return;
  }
  void refresh();
});
chrome.tabs.onActivated.addListener(() => void refresh());
chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === tabId && (change.url || change.status === 'complete')) void refresh();
});
void initPageLocale().then(() => {
  labelControls();
  onLocaleChange(relabel);
  initUpdateUi();
  void refresh();
});
