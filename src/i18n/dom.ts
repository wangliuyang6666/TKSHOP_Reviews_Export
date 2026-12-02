// Page-side language state for panel.html and setup.html.
import { saveValue, stored } from '../update-store.ts';
import { msg, type MessageKey, type Msg, type ParamsOf } from '../message.ts';
import { render, resolveLocale, type LanguagePreference, type Locale } from './index.ts';

const channel = new BroadcastChannel('tk-language');
const listeners = new Set<() => void>();
let locale: Locale = 'en';
let preference: LanguagePreference = 'auto';

export const currentLocale = () => locale;
export const languagePreference = () => preference;
export const show = (message: Msg) => render(locale, message);
export function t<K extends MessageKey>(key: K, ...params: ParamsOf<K>) {
  return render(locale, msg(key, ...params));
}
// Shows a message and records its key and tone, so tests and styles do not depend on wording.
export function setMsg(node: HTMLElement, message: Msg | null | undefined, tone?: string) {
  node.textContent = message ? show(message) : '';
  if (message) node.dataset.msg = message.key;
  else delete node.dataset.msg;
  if (message && tone) node.dataset.tone = tone;
  else delete node.dataset.tone;
}

// Static text lives in the catalog only. HTML carries keys, never wording.
const attributes = ['placeholder', 'aria-label', 'title'] as const;
export function applyStaticI18n(root: ParentNode = document) {
  document.documentElement.lang = locale;
  for (const node of root.querySelectorAll<HTMLElement>('[data-i18n]'))
    node.textContent = show({ key: node.dataset.i18n as MessageKey });
  for (const attribute of attributes)
    for (const node of root.querySelectorAll<HTMLElement>('[data-i18n-' + attribute + ']'))
      node.setAttribute(
        attribute,
        show({ key: node.getAttribute('data-i18n-' + attribute) as MessageKey }),
      );
}
async function load() {
  const saved = await stored<LanguagePreference>('language').catch(() => undefined);
  preference = saved === 'zh-CN' || saved === 'en' ? saved : 'auto';
  locale = resolveLocale(preference, chrome.i18n?.getUILanguage?.() ?? navigator.language);
  applyStaticI18n();
}
export async function initPageLocale() {
  await load();
  channel.onmessage = () => void load().then(() => listeners.forEach((listener) => listener()));
}
export function onLocaleChange(listener: () => void) {
  listeners.add(listener);
}
export async function setLanguage(next: LanguagePreference) {
  await saveValue('language', next);
  await load();
  listeners.forEach((listener) => listener());
  channel.postMessage(next);
}
