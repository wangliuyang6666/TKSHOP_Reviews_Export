import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { catalogs, createTranslator, locales, render, resolveLocale } from '../src/i18n/index.ts';
import { noticeText, skipReason, skipSummary } from '../src/i18n/describe.ts';
import { fail, isMsg, msg, toMsg } from '../src/message.ts';

const cjk = /[㐀-鿿＀-￯　-〿]/;
async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(path)));
    else if (/\.(ts|css)$/.test(entry.name)) found.push(path);
  }
  return found;
}
const pages = ['panel.html', 'setup.html', 'offscreen.html'];
const sourceFiles = await sources('src');
const catalogFiles = sourceFiles.filter((path) => path.includes(join('i18n', 'locales')));
const texts = new Map<string, string>();
for (const path of [...pages, ...sourceFiles]) texts.set(path, await readFile(path, 'utf8'));
const keys = Object.keys(catalogs['zh-CN']).sort();

// Calls a message function with a recording proxy to learn which parameters it reads.
function parametersOf(entry: unknown) {
  const used = new Set<string>();
  if (typeof entry !== 'function') return { used, output: String(entry) };
  const output = entry(
    new Proxy(
      {},
      {
        get: (_target, name) => {
          used.add(String(name));
          return 2;
        },
      },
    ),
  );
  return { used, output: String(output) };
}

test('every locale has the same keys, value kinds and parameters', () => {
  for (const locale of locales) {
    const catalog = catalogs[locale] as Record<string, unknown>;
    assert.deepEqual(Object.keys(catalog).sort(), keys, locale + ' keys differ from zh-CN');
    for (const key of keys) {
      const reference = parametersOf((catalogs['zh-CN'] as Record<string, unknown>)[key]);
      const actual = parametersOf(catalog[key]);
      assert.equal(
        typeof catalog[key],
        typeof (catalogs['zh-CN'] as Record<string, unknown>)[key],
        key,
      );
      assert.deepEqual([...actual.used].sort(), [...reference.used].sort(), locale + ' ' + key);
      assert.ok(actual.output.length > 0, locale + ' ' + key + ' renders nothing');
      assert.doesNotMatch(actual.output, /undefined|NaN|\[object/, locale + ' ' + key);
    }
  }
});

test('English text has no Chinese and Chinese wording stays in its catalog', () => {
  for (const key of keys)
    assert.doesNotMatch(
      parametersOf((catalogs.en as Record<string, unknown>)[key]).output,
      cjk,
      'en ' + key,
    );
  // These files match text on TikTok's own pages, name CSV columns, or read text
  // that releases up to 0.3.0 stored. None of it is interface wording.
  const allowed = new Map([
    [join('src', 'page.ts'), 9],
    [join('src', 'formats.ts'), 11],
    [join('src', 'storage.ts'), 1],
  ]);
  for (const [path, text] of texts) {
    if (path.endsWith('zh-CN.ts')) continue;
    const lines = text.split('\n').filter((line) => cjk.test(line));
    assert.equal(
      lines.length,
      allowed.get(path) ?? 0,
      path + ' has untranslated text:\n' + lines.join('\n'),
    );
  }
});

test('pages name only existing keys and every key is used', () => {
  const named = new Set<string>();
  for (const page of pages)
    for (const match of texts.get(page)!.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]*)"/g)) {
      assert.ok(keys.includes(match[1]), page + ' names unknown key ' + match[1]);
      named.add(match[1]);
    }
  for (const page of pages) {
    // A page carries keys, never wording: every element's own text must be empty.
    const body = texts.get(page)!.replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '');
    for (const match of body.matchAll(/>([^<]*)</g))
      assert.equal(match[1].trim(), '', page + ' has literal text: ' + match[1].trim());
  }
  const code = [...texts]
    .filter(([path]) => !catalogFiles.includes(path))
    .map(([, text]) => text)
    .join('\n');
  // Keys are always written out in full, so a plain search finds every use.
  for (const key of keys)
    assert.ok(named.has(key) || code.includes("'" + key + "'"), key + ' is never used');
});

test('language follows the saved choice, then the browser', () => {
  for (const [preference, ui, expected] of [
    ['auto', 'zh-CN', 'zh-CN'],
    ['auto', 'zh-TW', 'zh-CN'],
    ['auto', 'zh', 'zh-CN'],
    ['auto', 'en-US', 'en'],
    ['auto', 'ja', 'en'],
    [undefined, 'de', 'en'],
    ['en', 'zh-CN', 'en'],
    ['zh-CN', 'en-GB', 'zh-CN'],
    ['fr', 'zh-CN', 'zh-CN'],
  ] as const)
    assert.equal(resolveLocale(preference, ui), expected, preference + ' / ' + ui);
});

test('messages render nested causes, survive transport and never trust unknown keys', () => {
  const zh = createTranslator('zh-CN');
  assert.equal(zh('progress.collected', { count: 92, total: 92 }), '已采集 92 / 92 条');
  assert.equal(zh('export.submit', { format: zh('format.okendo.label') }), '导出 Okendo CSV');
  assert.equal(zh('export.submit', { format: zh('format.generic.label') }), '导出通用分析 CSV');
  const failed = msg('note.exportFailed', { cause: toMsg(fail('error.targetRequired')) });
  const copy = JSON.parse(JSON.stringify(failed));
  assert.ok(isMsg(copy));
  assert.equal(render('zh-CN', copy), '导出未完成。请先填写 Shopify 目标商品。');
  assert.equal(render('en', copy), 'The export did not finish. Enter the Shopify product first.');
  assert.equal(render('en', toMsg(new TypeError('Failed to fetch'))), 'Failed to fetch');
  assert.equal(render('en', toMsg('plain')), 'plain');
  assert.equal(render('en', { key: 'constructor' as never }), 'Something went wrong.');
  assert.equal(render('en', { key: 'no.such.key' as never }), 'Something went wrong.');
  for (const forged of [
    null,
    'text',
    { key: 1 },
    { key: 'a', params: [1] },
    { key: 'a', params: { x: {} } },
  ])
    assert.equal(isMsg(forged), false);
});

test('stored codes become readable reports in both languages', () => {
  const report = { count: 47, photos: 2, filtered: 0, skipped: { noUsableImage: 1 } };
  const downloaded = {
    tone: 'success' as const,
    text: msg('note.downloaded', { file: 'okendo-1-2026-12-02.csv' }),
    report,
  };
  assert.equal(
    noticeText('zh-CN', downloaded),
    '已下载 okendo-1-2026-12-02.csv。CSV 写入 47 条评论、2 个图片链接。跳过 1 条（没有可用图片 1 条）。',
  );
  assert.equal(
    noticeText('en', downloaded),
    'Downloaded okendo-1-2026-12-02.csv. The CSV has 47 reviews and 2 photo links. 1 skipped (1 without a usable photo).',
  );
  assert.equal(skipReason('zh-CN', 'missing:name+rating'), '缺少有效的昵称、评分');
  assert.equal(skipReason('en', 'missing:name+date'), 'without a valid name, date');
  assert.equal(
    skipSummary('zh-CN', { noBody: 45, bodyTooLong: 1 }),
    '缺少正文 45 条、正文超过 5,000 字符 1 条',
  );
  // Releases up to 0.3.0 stored the wording itself. It is shown unchanged.
  assert.equal(skipReason('en', '缺少正文'), '缺少正文');
});
