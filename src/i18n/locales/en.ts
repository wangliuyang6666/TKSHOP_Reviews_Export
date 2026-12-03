import type { Catalog } from './zh-CN.ts';

const count = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

export const en: Catalog = {
  'app.title': 'TikTok Shop Reviews Exporter',

  'language.label': 'Language',
  'language.auto': 'Follow browser',
  'language.zhCN': 'Chinese (Simplified)',
  'language.en': 'English',

  'source.heading': 'Source product',
  'empty.title': 'Open a TikTok Shop US product page to start',
  'empty.step1': 'Sign in to shop.tiktok.com with a buyer account.',
  'empty.step2': 'Open the product whose reviews you want.',
  'empty.step3': 'Come back to this panel.',
  'empty.guide': 'View the usage guide',
  'step.collect': 'Collect reviews',
  'step.options': 'Choose format and filters',
  'step.export': 'Export',
  'collect.intro':
    'The panel reads reviews as the product page loads them. You can close it while collecting.',
  'source.id': (p) => 'Product ID ' + p.id,
  'start.button': 'Start collecting',
  'start.replace': 'Collect this product and replace the batch',
  'start.replaceInfo': (p) => 'Product in this tab: ' + p.title + ' (' + p.id + ')',

  'phase.collecting': 'Collecting',
  'phase.paused': 'Collection paused',
  'phase.ready': 'Collection complete',
  'phase.checkingMedia': 'Checking photos',
  'phase.checkingCsv': 'Building CSV',
  'phase.downloading': 'Downloading',
  'progress.meterLabel': 'Reviews collected',
  'progress.pages': (p) => count(p.page, 'page') + ' checked',
  'progress.firstPage': 'Waiting for the first page',
  'progress.total': (p) => 'of ' + count(p.total, 'review'),
  'progress.summary': (p) =>
    count(p.count, 'review') +
    ', ' +
    count(p.pages, 'page') +
    ' checked, ' +
    count(p.photos, 'buyer photo'),
  'progress.waiting': 'Waiting for the product page to return its reviews.',
  'progress.collected': (p) => p.count + ' of ' + count(p.total, 'review') + ' collected',
  'progress.photos': (p) => count(p.photos, 'buyer photo') + ' collected',
  'progress.media': (p) => p.done + ' of ' + count(p.total, 'photo link') + ' checked',

  'export.formLabel': 'Export settings',
  'export.format': 'CSV format',
  'export.target': 'Shopify product',
  'export.targetPlaceholder': 'Paste the product link from Shopify admin',
  'export.moderation': "Open this store's moderation settings",
  'export.stars': 'Star rating',
  'export.anyStar': 'Any',
  'export.star': (p) => count(p.stars, 'star'),
  'export.beforeImport': 'Turn on manual moderation before importing',
  'export.photosOnly': 'Only reviews with buyer photos',
  'export.invalidSummary': 'Show reviews missing required fields',
  'export.issuesHeading': 'Photos to resolve',
  'export.submit': (p) => 'Export ' + p.format,
  'export.recheck': 'Check again and export',
  'export.waitingDownload': 'Waiting for the download…',
  'export.working': (p) => p.phase + '…',
  'target.mapped': (p) => 'Store ' + p.shop + ', product ID ' + p.id,
  'target.invalid': 'Use the admin.shopify.com link of a single product.',
  'target.empty': 'Open the product in Shopify admin and copy the link from the address bar.',
  'preview.count': (p) =>
    count(p.count, 'review') +
    ' will be exported' +
    (p.count ? '' : '. Change the filters or the format'),
  'preview.filtered': (p) => p.count + ' excluded by filters',
  'preview.skipped': (p) => p.count + ' ' + p.reason,
  'preview.details': (p) => [p.filtered, p.skipped].filter(Boolean).join('. '),
  'list.separator': ', ',
  'sentence.pair': (p) => p.first + ' ' + p.second,
  'issue.heading': (p) => p.name + ', ' + p.date,
  'issue.detail': (p) => 'Photo ' + p.images + ': ' + p.reason,
  'issue.textOnly': 'Export this review as text only',
  'invalid.item': (p) => p.name + ' (' + p.id + '): ' + p.fields,
  'invalid.noName': 'No name shown',
  'field.name': 'name',
  'field.rating': 'rating',
  'field.date': 'date',
  'field.body': 'text',

  'action.resume': 'Continue collecting',
  'action.pause': 'Pause collecting',
  'action.discard': 'Clear this batch',
  'action.focusProduct': 'Go to product page',
  'confirm.body': (p) =>
    'Any running task stops and the ' +
    count(p.count, 'collected review') +
    ' will be removed from this browser. Files you already downloaded are kept.',
  'confirm.title': 'Clear this batch?',
  'confirm.keep': 'Keep batch',
  'confirm.discard': 'Clear batch',

  'format.generic.label': 'Generic analysis CSV',
  'format.generic.name': 'Generic analysis',
  'format.generic.summary': 'Every review with original photo links, for spreadsheets.',
  'format.okendo.name': 'Okendo',
  'format.okendo.summary': 'Imports as pending, ready for moderation.',
  'format.judgeme.name': 'Judge.me',
  'format.judgeme.summary': 'Official template, up to 5 photos per review.',
  'format.okendo.label': 'Okendo CSV',
  'format.judgeme.label': 'Judge.me CSV',
  'format.judgeme.note':
    'In Judge.me, under Publishing and moderation, set auto-publish to manually curate all new reviews. Otherwise reviews that meet the store rules publish as soon as they import. Imported reviews show as Hidden until you publish them. Photos are fetched in the background, so check them at least 15 minutes later.',
  'skip.noBody': 'without text',
  'skip.bodyTooLong': 'with text over 5,000 characters',
  'skip.invalidRating': 'without a valid star rating',
  'skip.noUsableImage': 'without a usable photo',
  'skip.missingRequired': 'missing required fields',
  'skip.missing': (p) => 'without a valid ' + p.fields,

  'note.verifying': (p) =>
    'Finding and checking page ' + p.page + '. ' + count(p.count, 'review') + ' saved so far.',
  'note.restarting': 'Checking again from the first page.',
  'note.restartReason': (p) => 'Checked again from the first page because: ' + p.reason,
  'note.unlisted': (p) =>
    'The product page counts ' +
    count(p.total, 'review') +
    ', but its review list provides only ' +
    p.count +
    '. All of those are collected. The other ' +
    p.unlisted +
    ' cannot be read.',
  'note.paused': 'Paused. Continue from the same product page.',
  'note.tabClosed': 'The product page was closed. Open the same product again to continue.',
  'note.openProduct': (p) => 'Open the page of product ID ' + p.id + '.',
  'note.mediaIssues':
    'Some photos cannot be read right now. Try again, or export those reviews as text only.',
  'note.noMatches': 'No reviews match.',
  'note.downloaded': (p) => 'Downloaded ' + p.file + '.',
  'note.downloadIncomplete':
    'The download did not finish. This batch is kept, so you can export again.',
  'note.exportFailed': (p) => 'The export did not finish. ' + p.cause,
  'note.report': (p) =>
    'The CSV has ' +
    count(p.count, 'review') +
    ' and ' +
    count(p.photos, 'photo link') +
    '. ' +
    p.skipped +
    ' skipped' +
    (p.reasons ? ' (' + p.reasons + ')' : '') +
    '.',

  'error.unknown': 'Something went wrong.',
  'error.detail': (p) => p.detail,
  'legacy.text': (p) => p.text,
  'error.noBackground': 'The extension is not responding. Reopen the side panel.',
  'error.resumeOnOrigin':
    'Finish signing in or verifying on the original product page, then continue.',
  'error.noReader':
    'Could not reach the product page. Refresh it and make sure the product and its reviews are visible.',
  'error.tabGone':
    'The product page was closed, refreshed or left. Continue from the original product page.',
  'error.noValidPage': 'No valid page of reviews was received.',
  'error.checkpointChanged': (p) =>
    'The reviews or the total on page ' + p.page + ' differ from what was saved.',
  'error.batchCleared': 'This batch has been cleared.',
  'error.blobFailed': 'The CSV file could not be created.',
  'error.sourceChanged': 'The source product changed. Check it and try again.',
  'error.jobEnded': 'This task has ended. Reopen the side panel.',
  'error.staleRevision': 'The export settings or the task changed. Try again.',
  'error.busy': 'Wait for the current step to finish.',
  'error.openSourceProduct': "Open this batch's TikTok product to continue.",
  'error.checkImagesFirst': "Check this review's photos first.",
  'error.collectFirst': 'Finish collecting first.',
  'error.unknownAction': 'This action is not recognized.',
  'error.targetLink': 'Paste the full Shopify admin link of a single product.',
  'error.pageMismatch':
    'The product or page number does not match this task. Return to the original product to continue.',
  'error.invalidPage': 'The page did not return a valid set of reviews. Progress is saved.',
  'error.totalChanged': 'The number of reviews changed, so they need checking again.',
  'error.paginationGap': 'Pages repeat or are missing, so not every review has been checked.',
  'error.targetRequired': 'Enter the Shopify product first.',
  'error.invalidOptions': 'The export format or filters are not valid.',
  'error.storageAborted': 'Saving was cancelled.',
  'error.batchReplaced': 'This batch has been cleared or replaced.',
  'error.batchChanged': 'The batch changed. Check the source product and try again.',
  'error.jobReplaced': 'This task has ended or been replaced.',
  'error.jobStateChanged': 'The task changed.',
  'error.jobFinished': 'The task has ended.',
  'error.incompleteData':
    'TikTok did not return complete review data. Check the page for a sign-in or verification prompt.',
  'error.reviewIdentity': 'A review ID or its product could not be confirmed.',
  'error.imageField':
    'The buyer photo data changed. Keep this task and check the extension version.',
  'error.pageHttp': (p) => 'The page request failed with HTTP ' + p.status + '.',
  'error.challenge': 'Finish the verification on the product page, then continue.',
  'error.noSort':
    'The review sort menu was not found. Make sure you are signed in and can see the reviews.',
  'error.noSortOption': 'The sort option was not found.',
  'error.sortNotUpdated': 'The review sort has not updated yet.',
  'error.noSortControl': 'The review sort control was not found.',
  'error.unreadableReply': 'The reviews returned by the page could not be read.',
  'error.leftProduct': 'You left the product page.',
  'error.pageNotVerified': (p) =>
    'Page ' +
    p.page +
    ' could not be confirmed against its response, page number and total. Check the product page, then continue.',
  'error.totalChangedTo': (p) =>
    'The number of reviews changed from ' + p.from + ' to ' + p.to + '.',
  'error.cannotLocatePage': (p) =>
    'Saved page ' +
    p.page +
    ' cannot be found right now. Make sure the page controls are visible, then continue.',
  'error.returnToProduct': "Return to this task's TikTok product page.",
  'error.noReviewsSection':
    'No reviews appear on this page. Sign in or finish the verification, then continue.',
  'error.sortOrPageChanged':
    'The sort order or page number changed on the product page. Continue to return to the saved position.',
  'error.noNextPage': 'The next page was not found, so the collection is incomplete.',
  'error.readStopped': 'This read was paused.',
  'error.pageBusy': 'The page is still checking the previous step. Continue in a moment.',

  'media.hostNotAllowed': 'this photo is hosted outside the domains the extension can check.',
  'media.http': (p) => 'the photo request returned HTTP ' + p.status + '.',
  'media.unsupported': 'the file or response type is not a supported buyer photo.',
  'media.undecodable':
    'the photo could not be decoded. Try again or export this review as text only.',
  'media.notJpeg': 'the conversion service did not return a JPEG.',
  'media.galleryMismatch': 'the re-encoded Judge.me gallery link does not return the same photo.',

  'update.now': 'Update now',
  'update.settings': 'Update folder',
  'update.dismiss': 'Dismiss',
  'update.available': (p) => 'Version ' + p.target + ' is available',
  'update.authorize': 'Authorize and continue',
  'update.retry': 'Retry update',
  'update.installed': (p) => 'Updated to version ' + p.current + '.',
  'update.bindHint': 'Authorize the install folder to enable one-click updates.',
  'update.note.confirmed': 'Update confirmed. Getting ready.',
  'update.wait.collecting': 'The update starts when collecting finishes or is paused.',
  'update.wait.checking': 'The update starts when the photo check finishes.',
  'update.wait.downloading': 'The update starts when the CSV download finishes.',
  'update.note.checkFailed': (p) => p.cause + ' It will check again later.',
  'update.note.needsFolder':
    'Authorize the install folder in settings and the update will continue.',
  'update.note.downloading': (p) => 'Downloading and verifying version ' + p.version + '.',
  'update.note.verified': (p) => p.done + ' of ' + count(p.total, 'file') + ' verified.',
  'update.note.switching': 'New files verified. Switching versions.',
  'update.note.reloading': 'Reloading the extension.',
  'update.note.willRetry': (p) => p.cause + ' It will retry automatically.',
  'update.note.reselectFolder': 'Choose the install folder again and authorize it.',
  'update.error.noState': 'The update status could not be read.',
  'update.error.otherPending': 'Another confirmed update is already in progress.',
  'update.error.chromeTooOld': 'Update Chrome first, then retry this version.',
  'update.error.updating': 'The extension is updating. Try again shortly.',
  'update.error.switching': 'The extension is switching versions. Try again shortly.',
  'update.error.versionChanged': 'The available version changed. Check it again.',
  'update.error.signature': 'The release signature is not valid. The current version is kept.',
  'update.error.metadata': 'The signed manifest does not match this product or version.',
  'update.error.digest': 'The package size or SHA-256 does not match. The current version is kept.',
  'update.error.paths': 'The package has a file path that is not allowed, or it is too large.',
  'update.error.manifest': 'The extension manifest does not match the signed version.',
  'update.error.missingFiles': 'The package is missing files the extension needs.',
  'update.error.offline': 'GitHub cannot be reached right now.',
  'update.error.http': (p) => 'GitHub returned HTTP ' + p.status + '.',
  'update.error.origin': 'The download did not come from the release repository.',
  'update.error.tooLarge': 'The release file is larger than allowed.',
  'update.error.interrupted': 'The download was interrupted.',
  'update.error.noVersion': 'The release manifest has no valid version number.',
  'update.error.badVersion': 'The update version is not valid.',
  'update.error.wrongFolder': 'Choose the folder this extension was loaded from.',
  'update.error.notLoadedFolder':
    'That folder is not the one Chrome loaded this extension from. Choose the original install folder.',
  'update.error.insideFolder': (p) =>
    '“' +
    p.name +
    '” is inside the install folder. Choose the folder around it, the one that shows manifest.json.',
  'update.error.noExtension': (p) =>
    'This extension is not in “' + p.name + '”. Choose the folder that shows manifest.json.',
  'update.error.versionMoved':
    'The version in the folder changed. Reload the extension and check the install folder.',
  'update.error.verifyWrite': 'A file did not verify after writing. Retry the update.',
  'update.error.folderModified': 'Something else changed the install folder.',
  'update.error.manifestWrite': 'The extension manifest could not be written. Retry the update.',

  'setup.pageTitle': 'Update folder · TikTok Shop Reviews Exporter',
  'setup.title': 'Turn on one-click updates',
  'setup.intro':
    'Authorize the install folder once. After that, a new version installs in one click.',
  'setup.step1.title': 'Open the install folder',
  'setup.step1.body':
    'Open the extension details page and click the path after “Loaded from”. Your computer opens the install folder.',
  'setup.sample.label': 'Loaded from',
  'setup.sample.path': '~/Documents/TKShopReviews',
  'setup.sample.hint': 'Click this',
  'setup.locate': 'Open extension details',
  'setup.step2.title': 'Go up one level and drag the folder here',
  'setup.step2.mac':
    'Finder opens with manifest.json selected, inside the folder. Press ⌘↑ to go up one level. The install folder is now selected. Drag the whole folder here.',
  'setup.step2.win':
    'File Explorer opens with manifest.json selected, inside the folder. Press Alt+↑ to go up one level. The install folder is now selected. Drag the whole folder here.',
  'setup.step2.other':
    'The file manager opens with manifest.json selected, inside the folder. Go up one level, find that folder, and drag the whole folder here.',
  'setup.tree.folder': 'Install folder',
  'setup.tree.manifest': 'manifest.json',
  'setup.tree.versions': 'versions',
  'setup.tree.this': 'Drag this',
  'setup.tree.notThis': 'Not this',
  'setup.drop': 'Drop it anywhere on this page',
  'setup.cantDrag': 'Can’t drag it?',
  'setup.choose': 'Choose the folder instead',
  'setup.restoreTitle': 'One more step: allow writing',
  'setup.restore': 'Allow writing to this folder',
  'setup.change': 'Use another folder',
  'setup.doneTitle': 'One-click updates are on',
  'setup.doneIntro': 'You can close this page and return to the side panel.',
  'setup.bound': (p) =>
    'New versions are installed into “' + p.name + '”. Do not move or delete this folder.',
  'setup.cancelled': 'No folder was chosen.',
  'setup.needsWrite': 'Write permission for the install folder is required.',
  'setup.notFolder': 'That is a file. Go up one level and drag the whole install folder here.',
  'setup.dropped': (p) =>
    'Received “' + p.name + '”. When Chrome asks, allow it to edit files in the folder.',
  'setup.selectedNeedsWrite': (p) =>
    'Chrome withdrew write access to “' + p.name + '”. Allow it again to keep updating.',
};
