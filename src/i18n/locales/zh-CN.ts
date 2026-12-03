// The shape of every catalog comes from this file. A value is plain text or a function of
// named parameters. Add a key here and in every other locale; tests/i18n.test.ts checks parity.
type Text = string | ((params: never) => string);

export const zhCN = {
  'app.title': 'TikTok Shop 评论导出',

  'language.label': '语言',
  'language.auto': '跟随浏览器',
  'language.zhCN': '简体中文',
  'language.en': 'English',

  'source.heading': '来源商品',
  'empty.title': '打开 TikTok Shop 美国站的商品页，就可以开始采集',
  'empty.step1': '用买家账号登录 shop.tiktok.com。',
  'empty.step2': '打开要采集评论的商品详情页。',
  'empty.step3': '回到这个侧栏。',
  'empty.guide': '查看使用教程',
  'step.collect': '采集评论',
  'step.options': '选择格式与筛选',
  'step.export': '导出',
  'collect.intro': '侧栏会随商品页的加载读取评论。采集期间可以关闭侧栏。',
  'source.id': (p: { id: string }) => '商品 ID ' + p.id,
  'start.button': '开始采集',
  'start.replace': '开始采集当前商品并替换本批',
  'start.replaceInfo': (p: { title: string; id: string }) =>
    '当前标签页商品：' + p.title + ' · ' + p.id,

  'phase.collecting': '正在采集',
  'phase.paused': '采集已暂停',
  'phase.ready': '采集完成',
  'phase.checkingMedia': '正在检查图片',
  'phase.checkingCsv': '正在生成 CSV',
  'phase.downloading': '正在下载',
  'progress.meterLabel': '已采集的评论',
  'progress.pages': (p: { page: number }) => '已核对 ' + p.page + ' 页',
  'progress.firstPage': '等待第一页',
  'progress.total': (p: { total: number }) => '/ ' + p.total + ' 条评论',
  'progress.summary': (p: { count: number; pages: number; photos: number }) =>
    p.count + ' 条评论，核对 ' + p.pages + ' 页，买家图片 ' + p.photos + ' 张',
  'progress.waiting': '等待商品页返回完整评论。',
  'progress.collected': (p: { count: number; total: number }) =>
    '已采集 ' + p.count + ' / ' + p.total + ' 条',
  'progress.photos': (p: { photos: number }) => '共采集 ' + p.photos + ' 张买家图片',
  'progress.media': (p: { done: number; total: number }) =>
    '已检查 ' + p.done + ' / ' + p.total + ' 个图片地址',

  'export.formLabel': '导出设置',
  'export.format': 'CSV 格式',
  'export.target': 'Shopify 目标商品',
  'export.targetPlaceholder': '粘贴 Shopify 后台商品链接',
  'export.moderation': '打开目标店铺的审核设置',
  'export.stars': '星级',
  'export.anyStar': '不限',
  'export.star': (p: { stars: number }) => p.stars + ' 星',
  'export.beforeImport': '导入前先开启手动审核',
  'export.photosOnly': '仅带买家图片的评论',
  'export.invalidSummary': '查看缺少必填字段的评论',
  'export.issuesHeading': '需要处理的图片',
  'export.submit': (p: { format: string }) =>
    '导出' + (/^[A-Za-z]/.test(p.format) ? ' ' : '') + p.format,
  'export.recheck': '重新检查并导出',
  'export.waitingDownload': '等待下载完成…',
  'export.working': (p: { phase: string }) => p.phase + '…',
  'target.mapped': (p: { shop: string; id: string }) => p.shop + ' · 商品 ID ' + p.id,
  'target.invalid': '需要 admin.shopify.com 的单个商品后台链接。',
  'target.empty': '打开 Shopify 后台的对应商品，复制地址栏链接。',
  'preview.count': (p: { count: number }) =>
    '预计导出 ' + p.count + ' 条评论' + (p.count ? '' : '，请调整筛选条件或格式'),
  'preview.filtered': (p: { count: number }) => '筛选排除 ' + p.count + ' 条',
  'preview.skipped': (p: { reason: string; count: number }) => p.reason + ' ' + p.count + ' 条',
  'preview.details': (p: { filtered: string; skipped: string }) =>
    [p.filtered, p.skipped].filter(Boolean).join('。'),
  'list.separator': '、',
  'sentence.pair': (p: { first: string; second: string }) => p.first + p.second,
  'issue.heading': (p: { name: string; date: string }) => p.name + ' · ' + p.date,
  'issue.detail': (p: { images: string; reason: string }) => '图片 ' + p.images + ' · ' + p.reason,
  'issue.textOnly': '该条仅导正文',
  'invalid.item': (p: { name: string; id: string; fields: string }) =>
    p.name + ' · ' + p.id + ' · ' + p.fields,
  'invalid.noName': '未显示昵称',
  'field.name': '昵称',
  'field.rating': '评分',
  'field.date': '发布日期',
  'field.body': '正文',

  'action.resume': '继续采集',
  'action.pause': '暂停采集',
  'action.discard': '清除本批数据',
  'action.focusProduct': '切到商品页',
  'confirm.body': (p: { count: number }) =>
    '正在进行的操作会停止，已采集的 ' +
    p.count +
    ' 条评论将从本浏览器中删除。已下载的文件不受影响。',
  'confirm.title': '清除本批数据？',
  'confirm.keep': '保留数据',
  'confirm.discard': '清除数据',

  'format.generic.label': '通用分析 CSV',
  'format.generic.name': '通用分析',
  'format.generic.summary': '全部评论和原始图片链接，适合表格分析。',
  'format.okendo.name': 'Okendo',
  'format.okendo.summary': '以待审核状态导入 Okendo。',
  'format.judgeme.name': 'Judge.me',
  'format.judgeme.summary': '官方模板，每条最多 5 张图。',
  'format.okendo.label': 'Okendo CSV',
  'format.judgeme.label': 'Judge.me CSV',
  'format.judgeme.note':
    '在 Judge.me 的「发布与审核 → 自动发布条件」选择「手动审核所有新收到的评论」，否则符合店铺条件的评论导入后会直接发布。导入后评论显示为「已隐藏」，核对后手动发布。附图由后台抓取，请至少 15 分钟后再核对。',
  'skip.noBody': '缺少正文',
  'skip.bodyTooLong': '正文超过 5,000 字符',
  'skip.invalidRating': '缺少有效的星级',
  'skip.noUsableImage': '没有可用图片',
  'skip.missingRequired': '缺少必填字段',
  'skip.missing': (p: { fields: string }) => '缺少有效的' + p.fields,

  'note.verifying': (p: { page: number; count: number }) =>
    '正在定位并核对第 ' + p.page + ' 页，已保存 ' + p.count + ' 条评论。',
  'note.restarting': '正在从第一页重新核对。',
  'note.restartReason': (p: { reason: string }) => '从第一页重新核对的原因：' + p.reason,
  'note.unlisted': (p: { total: number; count: number; unlisted: number }) =>
    '商品页显示 ' +
    p.total +
    ' 条评论，评论列表实际只提供 ' +
    p.count +
    ' 条，已全部采集。其余 ' +
    p.unlisted +
    ' 条无法读取。',
  'note.paused': '已暂停，可以在原商品页继续。',
  'note.tabClosed': '商品页已关闭。重新打开相同商品后可以继续。',
  'note.openProduct': (p: { id: string }) => '请打开商品 ID ' + p.id + ' 的详情页。',
  'note.mediaIssues': '部分图片暂时不能读取。可重试，或为指定评论选择仅导正文。',
  'note.noMatches': '没有符合条件的评论。',
  'note.downloaded': (p: { file: string }) => '已下载 ' + p.file + '。',
  'note.downloadIncomplete': '下载未完成，已保留本次采集，可重新导出。',
  'note.exportFailed': (p: { cause: string }) => '导出未完成。' + p.cause,
  'note.report': (p: { count: number; photos: number; skipped: number; reasons: string }) =>
    'CSV 写入 ' +
    p.count +
    ' 条评论、' +
    p.photos +
    ' 个图片链接。跳过 ' +
    p.skipped +
    ' 条' +
    (p.reasons ? '（' + p.reasons + '）' : '') +
    '。',

  'error.unknown': '发生未知错误。',
  'error.detail': (p: { detail: string }) => p.detail,
  'legacy.text': (p: { text: string }) => p.text,
  'error.noBackground': '扩展后台没有响应，请重新打开侧栏。',
  'error.resumeOnOrigin': '请在原商品页完成登录或验证，再点击继续。',
  'error.noReader': '未能连接商品页，请刷新并确认商品和评论可见。',
  'error.tabGone': '商品页已关闭、刷新或离开，请在原商品页继续。',
  'error.noValidPage': '没有收到有效的评论页。',
  'error.checkpointChanged': (p: { page: number }) =>
    '第 ' + p.page + ' 页的评论标识或总数与保存时不同。',
  'error.batchCleared': '这批评论已被清除。',
  'error.blobFailed': 'CSV 下载文件创建失败。',
  'error.sourceChanged': '当前来源商品已改变，请重新核对。',
  'error.jobEnded': '该任务已结束，请重新打开侧栏。',
  'error.staleRevision': '导出设置或任务状态已变更。',
  'error.busy': '请等待当前操作完成。',
  'error.openSourceProduct': '请打开本任务对应的 TikTok 商品后继续。',
  'error.checkImagesFirst': '请先检查该条评论的图片。',
  'error.collectFirst': '请先完成采集。',
  'error.unknownAction': '无法识别的操作。',
  'error.targetLink': '请粘贴 Shopify 后台单个商品的完整链接。',
  'error.pageMismatch': '商品或页码与当前任务不一致，请回到原商品后继续。',
  'error.invalidPage': '网页没有返回有效的评论页，已保存进度。',
  'error.totalChanged': '评论总数已变化，需要重新核对。',
  'error.paginationGap': '分页有重复或缺口，尚未核对到全部评论。',
  'error.targetRequired': '请先填写 Shopify 目标商品。',
  'error.invalidOptions': '导出格式或筛选条件无效。',
  'error.storageAborted': '临时存储事务已取消。',
  'error.batchReplaced': '这批评论已被清除或替换。',
  'error.batchChanged': '当前批次已变更，请核对来源商品后重试。',
  'error.jobReplaced': '当前任务已结束或已更换。',
  'error.jobStateChanged': '任务状态已变更。',
  'error.jobFinished': '任务已结束。',
  'error.incompleteData': 'TikTok 没有返回完整的评论数据，请检查页面上的登录或验证提示。',
  'error.reviewIdentity': '评论标识或所属商品无法核对。',
  'error.imageField': '买家图片字段发生变化，请保留任务并检查扩展版本。',
  'error.pageHttp': (p: { status: number }) => '网页读取失败，HTTP ' + p.status + '。',
  'error.challenge': '请在商品页完成验证，然后点击继续。',
  'error.noSort': '未找到评论排序，请确认已登录并能看到商品评论。',
  'error.noSortOption': '未找到目标排序选项。',
  'error.sortNotUpdated': '评论排序尚未更新。',
  'error.noSortControl': '未找到评论排序控件。',
  'error.unreadableReply': '页面返回的评论无法读取。',
  'error.leftProduct': '已离开当前商品页。',
  'error.pageNotVerified': (p: { page: number }) =>
    '第 ' + p.page + ' 页的评论响应、页码或总数没有完成核对。请检查商品页后继续。',
  'error.totalChangedTo': (p: { from: number; to: number }) =>
    '商品的评论总数已从 ' + p.from + ' 变为 ' + p.to + '。',
  'error.cannotLocatePage': (p: { page: number }) =>
    '暂时无法定位已保存的第 ' + p.page + ' 页。请确认分页控件可见后继续。',
  'error.returnToProduct': '请回到本任务的 TikTok 商品页。',
  'error.noReviewsSection': '当前页面没有出现商品评论，请完成登录或验证后继续。',
  'error.sortOrPageChanged': '商品页的排序或页码已改变。点击继续可定位到上次保存的进度。',
  'error.noNextPage': '没有找到下一页，尚未采集完整。',
  'error.readStopped': '已暂停本次读取。',
  'error.pageBusy': '页面仍在核对上一项操作，请稍后继续。',

  'media.hostNotAllowed': '该图片地址超出扩展可匿名检查的媒体域名。',
  'media.http': (p: { status: number }) => '匿名读取返回 HTTP ' + p.status + '。',
  'media.unsupported': '文件格式或响应类型不是受支持的买家图片。',
  'media.undecodable': '图片文件未能完整解码，请重试或选择该条仅导正文。',
  'media.notJpeg': '转换服务没有返回 JPEG。',
  'media.galleryMismatch': 'Judge.me 大图链接重新编码后无法读取同一张图片。',

  'update.now': '立即更新',
  'update.settings': '更新目录',
  'update.dismiss': '关闭提示',
  'update.available': (p: { target: string }) => '有新版本 v' + p.target,
  'update.authorize': '授权并继续更新',
  'update.retry': '重试更新',
  'update.installed': (p: { current: string }) => '已成功更新到 v' + p.current + '。',
  'update.bindHint': '授权原安装目录后，即可一键更新。',
  'update.note.confirmed': '已确认更新，正在准备。',
  'update.wait.collecting': '采集完成或暂停后将自动更新。',
  'update.wait.checking': '图片预检完成后将自动更新。',
  'update.wait.downloading': 'CSV 下载完成后将自动更新。',
  'update.note.checkFailed': (p: { cause: string }) => p.cause + ' 稍后自动检查。',
  'update.note.needsFolder': '请在设置中授权原安装目录，授权后将继续更新。',
  'update.note.downloading': (p: { version: string }) => '正在下载并验证 v' + p.version + '。',
  'update.note.verified': (p: { done: number; total: number }) =>
    '已核验 ' + p.done + ' / ' + p.total + ' 个文件。',
  'update.note.switching': '已核验新版文件，正在切换版本。',
  'update.note.reloading': '正在重载扩展。',
  'update.note.willRetry': (p: { cause: string }) => p.cause + ' 将自动重试。',
  'update.note.reselectFolder': '请重新选择原安装目录并授权。',
  'update.error.noState': '无法读取更新状态。',
  'update.error.otherPending': '已有确认的更新正在处理。',
  'update.error.chromeTooOld': '请先升级 Chrome，再重试此版本。',
  'update.error.updating': '正在更新扩展，请稍后重试。',
  'update.error.switching': '正在切换扩展版本，请稍后重试。',
  'update.error.versionChanged': '可用版本已改变，请重新核对。',
  'update.error.signature': '发布签名校验失败，原有版本已保留。',
  'update.error.metadata': '签名清单与目标产品或版本不符。',
  'update.error.digest': '安装包大小或 SHA-256 不符，原有版本已保留。',
  'update.error.paths': '安装包含有不允许的文件路径或超过大小限制。',
  'update.error.manifest': '扩展清单与已签名版本不符。',
  'update.error.missingFiles': '安装包缺少扩展运行所需的文件。',
  'update.error.offline': '暂时无法连接 GitHub。',
  'update.error.http': (p: { status: number }) => 'GitHub 返回 HTTP ' + p.status + '。',
  'update.error.origin': '附件来源与发布仓库不符。',
  'update.error.tooLarge': '发行附件超过大小限制。',
  'update.error.interrupted': '下载中断。',
  'update.error.noVersion': '正式版更新清单缺少有效版本号。',
  'update.error.badVersion': '无效的更新版本。',
  'update.error.wrongFolder': '请选择此扩展原来加载的文件夹。',
  'update.error.notLoadedFolder': '所选文件夹不是 Chrome 当前加载的目录，请选择原安装文件夹。',
  'update.error.insideFolder': (p: { name: string }) =>
    '「' + p.name + '」在安装文件夹里面。请选择它外面、能直接看到 manifest.json 的那个文件夹。',
  'update.error.noExtension': (p: { name: string }) =>
    '「' + p.name + '」里没有找到本扩展。请选择能直接看到 manifest.json 的那个文件夹。',
  'update.error.versionMoved': '目录中的版本已改变，请重新加载并核对安装目录。',
  'update.error.verifyWrite': '文件写后校验失败，请重试更新。',
  'update.error.folderModified': '安装目录已被其他操作修改。',
  'update.error.manifestWrite': '扩展清单写入失败，请重试更新。',

  'setup.pageTitle': '设置更新目录 · TikTok Shop 评论导出',
  'setup.title': '开启一键更新',
  'setup.intro': '授权一次安装文件夹，以后有新版本点一下就能装好。',
  'setup.step1.title': '打开安装文件夹',
  'setup.step1.body': '打开扩展详情页，点击「加载来源」后面的路径，电脑会打开安装文件夹。',
  'setup.sample.label': '加载来源',
  'setup.sample.path': '~/文档/TKShopReviews',
  'setup.sample.hint': '点这里',
  'setup.locate': '打开扩展详情页',
  'setup.step2.title': '回到上一层，把文件夹拖到这里',
  'setup.step2.mac':
    '访达打开后选中的是里面的 manifest.json。按 ⌘↑ 回到上一层，这时被选中的就是安装文件夹，把它整个拖过来。',
  'setup.step2.win':
    '资源管理器打开后选中的是里面的 manifest.json。按 Alt+↑ 回到上一层，这时被选中的就是安装文件夹，把它整个拖过来。',
  'setup.step2.other':
    '文件管理器打开后选中的是里面的 manifest.json。回到上一层，找到刚才那个文件夹，把它整个拖过来。',
  'setup.tree.folder': '安装文件夹',
  'setup.tree.manifest': 'manifest.json',
  'setup.tree.versions': 'versions',
  'setup.tree.this': '拖这个',
  'setup.tree.notThis': '不是这个',
  'setup.drop': '拖到本页任意位置',
  'setup.cantDrag': '拖不了？',
  'setup.choose': '手动选择文件夹',
  'setup.restoreTitle': '还差一步：允许写入',
  'setup.restore': '允许写入此文件夹',
  'setup.change': '更换文件夹',
  'setup.doneTitle': '一键更新已开启',
  'setup.doneIntro': '可以关闭此页，回到扩展侧栏。',
  'setup.bound': (p: { name: string }) =>
    '新版本会装进「' + p.name + '」。请不要移动或删除这个文件夹。',
  'setup.cancelled': '已取消选择。',
  'setup.needsWrite': '需要安装文件夹的写入权限。',
  'setup.notFolder': '拖进来的是文件。请回到上一层，把整个安装文件夹拖过来。',
  'setup.dropped': (p: { name: string }) =>
    '已收到「' + p.name + '」。Chrome 询问时，请允许编辑其中的文件。',
  'setup.selectedNeedsWrite': (p: { name: string }) =>
    'Chrome 收回了「' + p.name + '」的写入权限。重新允许后才能继续更新。',
} satisfies Record<string, Text>;

export type Catalog = typeof zhCN;
