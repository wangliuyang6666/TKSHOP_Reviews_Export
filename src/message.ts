// User-facing text is produced as a key plus parameters and rendered by the page that shows it.
// The worker and content scripts never build sentences, so text follows the viewer's language
// even after it has been stored. Only the type of the catalog is imported here: content
// scripts that use this module do not bundle the translations.
import type { Catalog } from './i18n/locales/zh-CN.ts';

export type MessageKey = keyof Catalog;
export interface Msg {
  key: MessageKey;
  params?: Record<string, string | number | Msg>;
}
// A string parameter may itself be a message, e.g. the cause inside "Export failed. {cause}".
type Loose<P> = { [N in keyof P]: P[N] extends string ? P[N] | Msg : P[N] };
export type ParamsOf<K extends MessageKey> = Catalog[K] extends (params: infer P) => string
  ? [params: Loose<P>]
  : [];

export function msg<K extends MessageKey>(key: K, ...params: ParamsOf<K>): Msg {
  const values = params[0] as Msg['params'];
  return values ? { key, params: values } : { key };
}

export class Problem extends Error {
  msg: Msg;
  constructor(message: Msg) {
    super(message.key);
    this.msg = message;
  }
}
export function fail<K extends MessageKey>(key: K, ...params: ParamsOf<K>) {
  return new Problem(msg(key, ...params));
}

// Messages cross from the page's MAIN world to the content script, the worker, IndexedDB and
// the panel. Each hop checks the shape; rendering falls back for keys it does not know.
export function isMsg(value: unknown, depth = 0): value is Msg {
  if (typeof value !== 'object' || value === null || depth > 3) return false;
  const { key, params } = value as { key?: unknown; params?: unknown };
  if (typeof key !== 'string' || key.length > 80) return false;
  if (params === undefined) return true;
  if (typeof params !== 'object' || params === null || Array.isArray(params)) return false;
  return Object.values(params).every(
    (v) => typeof v === 'string' || typeof v === 'number' || isMsg(v, depth + 1),
  );
}
export function toMsg(e: unknown): Msg {
  if (e instanceof Problem) return e.msg;
  if (isMsg(e)) return e;
  return { key: 'error.detail', params: { detail: e instanceof Error ? e.message : String(e) } };
}

export type Tone = 'info' | 'success' | 'warning' | 'error';
