import { initUpdateUi } from './update-ui.ts';
import { collectedAll, parseTarget, type Job, type Source } from './core.ts';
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
import { present } from './panel-model.ts';

const repository = 'https://github.com/wangliuyang6666/TKSHOP_Reviews_Export';
function el<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const exportForm = el<HTMLFormElement>('export-form');
const target = el<HTMLInputElement>('target');
const moderationSettings = el<HTMLAnchorElement>('moderation-settings');
const formatGroup = el('format');
const photosOnly = el<HTMLInputElement>('photos-only');
const allStars = el<HTMLInputElement>('all-stars');
const language = el<HTMLSelectElement>('language');
const start = el<HTMLButtonElement>('start');
const starInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="rating"]')];
// One radio card per registered format. Its name and summary are filled in by labelControls().
const formatInputs = Object.keys(formats).map((id) => {
  const card = document.createElement('label'),
    input = document.createElement('input');
  card.className = 'card';
  input.type = 'radio';
  input.name = 'format';
  input.value = id;
  const summary = document.createElement('span');
  summary.className = 'muted';
  card.append(input, document.createElement('strong'), summary);
  formatGroup.append(card);
  return input;
});
let preview: Omit<ExportReport, 'photos'> | undefined;
let confirmedBatch: string | undefined;
let job: Job | null = null,
  currentSource: Source | null = null,
  tabId = -1,
  busy = false,
  loaded = false,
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
  message('error', failure ? show(failure) : '', failure?.key, 'error');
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
// Text that does not depend on the task but needs parameters or comes from the format registry.
function labelControls() {
  for (const input of formatInputs) {
    const format = formats[input.value as ExportFormat];
    input.nextElementSibling!.textContent = t(format.name);
    input.parentElement!.lastElementChild!.textContent = t(format.summary);
  }
  for (const input of starInputs) {
    const stars = Number(input.value);
    input.nextElementSibling!.textContent = stars + ' ★';
    input.setAttribute('aria-label', t('export.star', { stars }));
  }
  language.value = languagePreference();
  el<HTMLAnchorElement>('guide').href =
    repository + (currentLocale() === 'en' ? '/blob/main/README.en.md' : '#readme');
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
    busy || job.phase !== 'ready' || !collectedAll(job) || !preview?.count || !validTarget;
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
      detail = document.createElement('span');
    row.className = 'issue';
    detail.className = 'muted';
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
  if (!loaded) return;
  const locale = currentLocale();
  const view = present(job, currentSource, tabId, busy);
  const source = job?.source ?? currentSource;
  el('empty').hidden = !view.empty;
  el('source').hidden = !source;
  el('steps').hidden = view.empty;
  text('source-title', source?.title ?? '');
  text('source-id', source ? t('source.id', { id: source.id }) : '');
  for (const [step, state] of Object.entries(view.steps)) {
    const node = el('step-' + step);
    node.dataset.state = state;
    if (state === 'current') node.setAttribute('aria-current', 'step');
    else node.removeAttribute('aria-current');
  }

  // Starting is the primary action until a batch exists. Replacing a batch is a side offer.
  el('start-form').hidden = !view.replacing;
  message('replace-info', view.replacing ? t('start.replaceInfo', currentSource!) : '');
  const slot = view.replacing ? el('replace-slot') : el('action-bar');
  if (start.parentElement !== slot) slot.append(start);
  start.className = view.replacing ? 'btn secondary' : 'btn primary';
  start.hidden = !view.start.shown;
  start.disabled = !view.start.enabled;
  start.textContent = t(view.replacing ? 'start.replace' : 'start.button');

  el('task').hidden = !job;
  el('collect-intro').hidden = !!job;
  el('settings').hidden = el('export-content').hidden = !view.complete;
  el('export').hidden = !view.complete;
  el('pause').hidden = !view.pause;
  el('resume').hidden = !view.resume.shown;
  el<HTMLButtonElement>('resume').disabled = !view.resume.enabled;
  el('discard').hidden = !job;
  el<HTMLButtonElement>('discard').disabled = busy;
  const phase = el('phase');
  if (!job) {
    phase.textContent = t('step.collect');
    delete phase.dataset.phase;
    el('preview').hidden = el('notice').hidden = true;
    issueSignature = '';
    forgetInvalid();
    return;
  }
  const j = job;
  const format = formats[j.options.format];
  for (const input of formatInputs) input.checked = input.value === j.options.format;
  message('format-note', format.importNote ? t(format.importNote) : '');
  el('format-callout').hidden = !format.importNote;
  allStars.checked = !j.options.ratings.length;
  for (const input of starInputs) input.checked = j.options.ratings.includes(Number(input.value));
  photosOnly.checked = j.options.photosOnly;
  // The heading names the collection. Checking and downloading show on the export button.
  phase.textContent = t(view.complete ? 'phase.ready' : phaseKeys[j.phase as 'collecting']);
  phase.dataset.phase = j.phase;

  // Collection: a large count while it runs, one summary line once it is done.
  el('collect-live').hidden = el('collect-facts').hidden = view.complete;
  text('count-value', j.total === null ? '' : j.count);
  text(
    'count-total',
    j.total === null ? t('progress.waiting') : t('progress.total', { total: j.total }),
  );
  text('page-no', j.page ? t('progress.pages', { page: j.page }) : t('progress.firstPage'));
  message('source-photos', j.page ? t('progress.photos', { photos: j.counts.photos }) : '');
  const meter = el<HTMLProgressElement>('meter');
  if (j.total === null) meter.removeAttribute('value');
  else {
    meter.max = Math.max(1, j.total);
    meter.value = j.total === 0 ? 1 : j.count;
  }
  message(
    'collect-summary',
    view.complete
      ? t('progress.summary', { count: j.count, pages: j.page, photos: j.counts.photos })
      : '',
  );
  // One live region for screen readers, with the full sentence the visible numbers stand for.
  const checked = j.phase === 'checking' && media?.key === j.id + ':' + j.revision ? media : null;
  const progress = checked
    ? t('progress.media', checked)
    : j.total === null
      ? t('progress.waiting')
      : t('progress.collected', { count: j.count, total: j.total });
  text('progress-label', progress);
  message('media-progress', checked ? progress : '');
  message(
    'unlisted-note',
    view.complete && j.unlisted && j.total !== null
      ? t('note.unlisted', { total: j.total, count: j.count, unlisted: j.unlisted })
      : '',
    'note.unlisted',
  );
  message(
    'restart-note',
    j.restart ? t('note.restartReason', { reason: show(j.restart) }) : '',
    j.restart?.key,
  );

  // Export: the live count sits beside the button, the reasons behind it in the step.
  el<HTMLFieldSetElement>('settings').disabled = view.settingsLocked;
  el('preview').hidden = !preview || !view.complete;
  if (preview) {
    text('matches', t('preview.count', { count: preview.count }));
    message(
      'skipped',
      t('preview.details', {
        filtered: preview.filtered ? t('preview.filtered', { count: preview.filtered }) : '',
        skipped: skipSummary(locale, preview.skipped),
      }),
    );
  } else message('skipped', '');
  el('invalid-details').hidden =
    j.options.format !== 'okendo' || !j.counts.invalid || j.phase !== 'ready';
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

  // The note belongs to the step the task is in.
  let note = j.notice ? noticeText(locale, j.notice) : '';
  if (j.phase === 'paused' && currentSource?.id !== j.source.id) {
    const hint = t('note.openProduct', { id: j.source.id });
    note = note ? t('sentence.pair', { first: note, second: hint }) : hint;
  }
  const tone = j.notice?.tone ?? 'info';
  message('task-note', note, j.notice?.text.key, tone);
  el('focus-product').hidden = !view.focusProduct;
  const notice = el('notice');
  notice.hidden = !note && !view.focusProduct;
  notice.dataset.tone = j.phase === 'paused' && tone === 'info' ? 'warning' : tone;
  const home = el(view.complete ? 'export-notice' : 'collect-notice');
  if (notice.parentElement !== home) home.append(notice);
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
    loaded = true;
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
exportForm.onsubmit = (event) => {
  event.preventDefault();
  void act('export', { target: target.value });
};
function configure() {
  const ratings = starInputs.filter((input) => input.checked).map((input) => Number(input.value));
  void act('configure', {
    options: {
      format: formatInputs.find((input) => input.checked)?.value as ExportFormat,
      ratings,
      photosOnly: photosOnly.checked,
    },
  });
}
allStars.onchange = () => {
  for (const input of starInputs) input.checked = false;
  configure();
};
for (const input of [...starInputs, photosOnly, ...formatInputs]) input.onchange = configure;
for (const action of ['pause', 'resume']) el(action).onclick = () => void act(action);
el('focus-product').onclick = () => {
  if (job) void chrome.tabs.update(job.tab, { active: true }).catch(() => refresh());
};
const confirm = el<HTMLDialogElement>('confirm');
function describeConfirm() {
  text('confirm-body', t('confirm.body', { count: job?.count ?? 0 }));
}
el('discard').onclick = () => {
  confirmedBatch = job?.id;
  confirm.returnValue = '';
  describeConfirm();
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
  message('error', failure ? show(failure) : '', failure?.key, 'error');
  renderInvalid();
  describeConfirm();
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
