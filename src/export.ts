import type { MediaIssue, Review, Source, Target } from './core.ts';
import {
  formats,
  selectReviews,
  serialize,
  type ExportOptions,
  type ExportReport,
  type ExportRow,
} from './formats.ts';
import { inspectImages, type MediaServices } from './media.ts';
import { fail } from './message.ts';

type ExportResult = { issues: MediaIssue[] } | { csv: string; report: ExportReport };

export async function prepareExport(
  reviews: Review[],
  source: Source,
  target: Target | undefined,
  options: ExportOptions,
  omit: Set<string>,
  services: MediaServices = {},
): Promise<ExportResult> {
  const format = formats[options.format];
  if (format.needsTarget && !target) throw fail('error.targetRequired');
  const selection = selectReviews(reviews, options);
  const report: ExportReport = {
    count: 0,
    photos: 0,
    filtered: selection.filtered,
    skipped: selection.skipped,
  };
  let images: Map<string, string[]> | undefined;
  if (format.media) {
    const checked = await inspectImages(
      selection.rows,
      format.media,
      options.photosOnly ? new Set() : omit,
      services,
    );
    if (checked.issues.length && !options.photosOnly) return { issues: checked.issues };
    images = checked.images;
  }
  const rows: ExportRow[] = [];
  for (const review of selection.rows) {
    const links = images
      ? (images.get(review.id) ?? [])
      : review.images.filter((url) => url.trim());
    if (options.photosOnly && !links.length) {
      report.skipped.noUsableImage = (report.skipped.noUsableImage ?? 0) + 1;
      continue;
    }
    rows.push({ review, images: links });
    report.photos += links.length;
  }
  report.count = rows.length;
  return { csv: rows.length ? serialize(format, rows, source, target) : '', report };
}
