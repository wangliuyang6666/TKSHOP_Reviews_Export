// Pure rendering: no chrome.*, DOM or storage, so Node tests can import it directly.
import { zhCN, type Catalog } from './locales/zh-CN.ts';
import { en } from './locales/en.ts';
import { isMsg, msg, type MessageKey, type Msg, type ParamsOf } from '../message.ts';

export type Locale = 'zh-CN' | 'en';
export type LanguagePreference = 'auto' | Locale;
export const catalogs: Record<Locale, Catalog> = { 'zh-CN': zhCN, en };
export const locales = Object.keys(catalogs) as Locale[];

export function resolveLocale(preference: unknown, uiLanguage: string): Locale {
  if (preference === 'zh-CN' || preference === 'en') return preference;
  return /^zh(?:[-_]|$)/i.test(uiLanguage) ? 'zh-CN' : 'en';
}

export function render(locale: Locale, message: Msg, depth = 0): string {
  const catalog = catalogs[locale] as Record<string, Catalog[MessageKey]>;
  const entry = Object.hasOwn(catalog, message.key) ? catalog[message.key] : undefined;
  if (entry === undefined) return catalogs[locale]['error.unknown'];
  if (typeof entry === 'string') return entry;
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(message.params ?? {}))
    params[name] = isMsg(value) ? (depth < 3 ? render(locale, value, depth + 1) : '') : value;
  try {
    return (entry as (p: Record<string, string | number>) => string)(params);
  } catch {
    return catalogs[locale]['error.unknown'];
  }
}

export function createTranslator(locale: Locale) {
  return <K extends MessageKey>(key: K, ...params: ParamsOf<K>) =>
    render(locale, msg(key, ...params));
}
