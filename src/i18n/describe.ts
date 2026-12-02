// Turns the codes that the worker stores (skip reasons, field names, export reports) into text.
import type { FieldCode, Notice } from '../core.ts';
import type { ExportReport } from '../formats.ts';
import type { MessageKey } from '../message.ts';
import { createTranslator, render, type Locale } from './index.ts';

const fieldKeys: Record<FieldCode, MessageKey> = {
  name: 'field.name',
  rating: 'field.rating',
  date: 'field.date',
  body: 'field.body',
};
const skipKeys: Record<string, MessageKey> = {
  noBody: 'skip.noBody',
  bodyTooLong: 'skip.bodyTooLong',
  invalidRating: 'skip.invalidRating',
  noUsableImage: 'skip.noUsableImage',
  missingRequired: 'skip.missingRequired',
};

export function fieldList(locale: Locale, fields: readonly string[]) {
  return fields
    .map((field) =>
      Object.hasOwn(fieldKeys, field)
        ? render(locale, { key: fieldKeys[field as FieldCode] })
        : field,
    )
    .join(render(locale, { key: 'list.separator' }));
}
export function skipReason(locale: Locale, code: string) {
  if (code.startsWith('missing:'))
    return createTranslator(locale)('skip.missing', {
      fields: fieldList(locale, code.slice('missing:'.length).split('+')),
    });
  // Text stored by releases up to 0.3.0 is not a code. Show it as it was written.
  return Object.hasOwn(skipKeys, code) ? render(locale, { key: skipKeys[code] }) : code;
}
export function skipSummary(locale: Locale, skipped: Record<string, number>) {
  const t = createTranslator(locale);
  return Object.entries(skipped)
    .map(([code, count]) => t('preview.skipped', { reason: skipReason(locale, code), count }))
    .join(t('list.separator'));
}
export function reportText(locale: Locale, report: ExportReport) {
  return createTranslator(locale)('note.report', {
    count: report.count,
    photos: report.photos,
    skipped: Object.values(report.skipped).reduce((sum, count) => sum + count, 0),
    reasons: skipSummary(locale, report.skipped),
  });
}
export function noticeText(locale: Locale, notice: Notice) {
  const text = render(locale, notice.text);
  return notice.report
    ? createTranslator(locale)('sentence.pair', {
        first: text,
        second: reportText(locale, notice.report),
      })
    : text;
}
