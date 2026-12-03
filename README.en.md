# TikTok Shop Reviews Exporter

[简体中文](README.md) | English

A Chrome extension that collects the buyer reviews of one TikTok Shop US product, lets you filter them by star rating and buyer photos in the side panel, and exports them as CSV: a generic file for spreadsheet analysis, or a file ready to import into Okendo or Judge.me.

<p>
  <img src="docs/images/en/filters.png" alt="Choosing a format and filters after collecting" width="300" />
  <img src="docs/images/en/filters-dark.png" alt="Dark mode" width="300" />
</p>

> This is an unofficial open-source tool. It is not affiliated with TikTok, Shopify, Okendo or Judge.me. Read the [disclaimer](#disclaimer) before using it.

Most of the detailed documentation under `docs/` is written in Chinese. This page covers everything needed to install and use the extension.

## Features

- **Complete collection.** Pages through every review and buyer photo of a product and checks the count on each page, so nothing is missed or duplicated.
- **Resumable.** Pauses when TikTok asks for a sign-in or a puzzle, then continues where it stopped, even after the side panel or the browser was closed.
- **Filters.** Pick any star ratings, or keep only reviews with buyer photos. The number of reviews that will be exported updates as you choose.
- **Three CSV formats.** Generic analysis, Okendo and Judge.me. One batch can be exported again and again with different formats and filters.
- **Moderation first.** Review-app formats are written as pending, and photos are checked for readability before export.
- **One-click updates**, installed only after the release signature is verified.
- **English and Chinese interface**, with dark mode.
- **Local data.** No account, no telemetry, no server run by the author. See [Permissions and privacy](#permissions-and-privacy).

## Install

You need desktop Chrome 120 or later. The extension is not on the Chrome Web Store. It is installed as an unpacked extension, which takes about two minutes.

1. **Download.** Open the [latest release](https://github.com/wangliuyang6666/TKSHOP_Reviews_Export/releases/latest) and download `TKSHOP-Reviews-Exporter-x.y.z.zip` from Assets.
2. **Unzip it into a permanent folder**, for example a new `TKShopReviews` folder under Documents.
   - After unzipping, `manifest.json` should be directly inside that folder.
   - Updates are written into this folder, so do not move or delete it later.
   - Do not use a system folder, the browser profile folder or `AppData` on Windows. Chrome does not let extensions write there.
3. **Open the extensions page.** Type `chrome://extensions` in the address bar and press Enter.
4. **Turn on Developer mode** with the switch at the top right. Keep it on afterwards.
5. **Load the extension.** Click **Load unpacked** at the top left and choose the folder from step 2. TikTok Shop Reviews Exporter appears in the list.
6. **Pin it.** Click the puzzle icon in the toolbar, then the pin next to the extension's name.

Click the extension's toolbar icon to open the side panel.

## Use

### 1. Open a product page

Sign in to [shop.tiktok.com](https://shop.tiktok.com) with a buyer account, open the product you want (its address looks like `shop.tiktok.com/us/pdp/…`), and click the extension icon.

<p>
  <img src="docs/images/en/empty.png" alt="Guidance when the tab is not a product page" width="280" />
  <img src="docs/images/en/start.png" alt="Product recognized, ready to start" width="280" />
</p>

The top of the panel shows the product name and ID it recognized. Check them before you continue.

### 2. Start collecting

Click **Start collecting** at the bottom. The extension switches the review sort order on the product page and moves through the pages. The panel shows how many reviews and pages are done.

<img src="docs/images/en/collecting.png" alt="Collection in progress" width="280" />

- Keep the product tab open while collecting. You can close the side panel and collection continues.
- Use **Pause collecting** and **Continue collecting** to stop and resume.

### 3. If TikTok asks you to sign in or verify

TikTok sometimes asks for a sign-in or a puzzle. Collection pauses and the panel tells you why.

<img src="docs/images/en/paused.png" alt="Verification needed on the product page" width="280" />

Finish the verification on the product page, then click **Continue collecting**. Nothing collected so far is lost. The extension confirms its last position before going on.

### 4. Choose a format and filters

When every review is collected, steps 2 and 3 open.

| Format | Use it to | Also needs |
| --- | --- | --- |
| Generic analysis | Analyze reviews in a spreadsheet. Every review, with original photo links | Nothing |
| Okendo | Import into Okendo. Reviews are written as pending | The Shopify product link |
| Judge.me | Import into Judge.me with the official template, up to 5 photos per review | The Shopify product link |

- **Shopify product.** Open the product these reviews belong to in Shopify admin and paste the link from the address bar, such as `https://admin.shopify.com/store/your-store/products/1234567890`. The panel shows the store and product ID it read so you can check them.
- **Star rating.** "Any" by default. Select several, for example only 4 and 5 stars.
- **Only reviews with buyer photos.** Keeps reviews that include photos.

Each change updates the count at the bottom. Step 3 explains how many reviews the filters exclude and how many are skipped because they do not meet the format's requirements.

### 5. Export

Click the export button at the bottom. The CSV is saved to your downloads folder with a name like `okendo-8836000000001-2026-12-02.csv` (format, product ID, date).

The Okendo and Judge.me formats first check that buyer photos can be read. Photos that cannot are listed:

<p>
  <img src="docs/images/en/photos.png" alt="Photos to resolve" width="280" />
  <img src="docs/images/en/exported.png" alt="Export finished" width="280" />
</p>

- Click **Check again and export** to retry, or
- tick **Export this review as text only** for that review.

When the export finishes, the note states how many reviews and photo links were written, and how many were skipped and why.

**Before importing into a review app,** make sure reviews will wait for moderation. In Judge.me, set auto-publish to manually curate all new reviews first, otherwise reviews can publish as soon as they import. The step-by-step [import guide](docs/import-guide.md) is in Chinese.

### 6. Export again, switch products, clear

- **Export again.** Change the format or filters and export the same batch as often as you like. There is no need to collect again.
- **Another product.** Open a different product page and the panel offers to collect it and replace the batch.
- **Clear.** Click **Clear this batch** and confirm to remove the saved reviews from the browser. Files you already downloaded are kept.

<img src="docs/images/en/confirm.png" alt="Confirmation before clearing" width="280" />

## One-click updates

The extension checks for a new version every 6 hours. Authorize the install folder once:

The setup page opens by itself right after you install the extension. You can also open it with **Update folder** at the bottom of the side panel.

1. Click **Open extension details**. On the page that opens, click the path after **Loaded from**. Your computer opens the install folder with `manifest.json` selected inside it.
2. Go up one level (⌘↑ on macOS, Alt+↑ on Windows). The install folder is now selected. Drag the whole folder onto the setup page. If you cannot drag it, click **Choose the folder instead**.
3. When Chrome asks, allow it to edit files in that folder.

Drag the folder that shows `manifest.json`, not the `versions` folder inside it. If you pick the folder one level above, the extension finds the install folder inside it.

<img src="docs/images/en/setup.png" alt="Update folder setup" width="520" />

When a new version is available, a banner appears at the top of the panel and the toolbar icon shows NEW. Click **Update now**. The extension verifies the release signature, installs the version and reloads itself.

<img src="docs/images/en/update.png" alt="Banner for an available version" width="280" />

- While collecting, checking photos or downloading, the update waits for that step to finish.
- The switch happens only after every new file has been verified. If anything fails, the current version keeps working.
- If Chrome asks for write permission again, click **Authorize and continue**. Chrome 120 and 121 may ask again after a restart.
- Saved reviews, collection progress and your language choice survive an update.

**Upgrading from 0.1 or 0.2.** Those versions cannot update themselves. Unzip the new package over the original install folder, click **Reload** on the extension's card at `chrome://extensions`, then set the update folder as described above.

## CSV formats

| Format | Contents | Photos |
| --- | --- | --- |
| Generic analysis | One row per review: product name, product ID, review ID, user name, time, stars, text, variant, country or region, photo count and links. Column names are in Chinese | Every original photo link |
| Okendo | Reviews with a name, date, text and star rating, written with `status=pending` | Original links for JPEG, PNG and HEIC. WebP is converted to JPEG |
| Judge.me | The official template columns, with the Shopify product ID and `curated=not-yet` | Up to 5 JPEG or PNG photos. Other formats are converted to JPEG when possible |

To open the generic CSV in Excel, use Data → From Text/CSV and set the two ID columns to Text, or long IDs lose digits.

## Troubleshooting

**The panel keeps asking me to open a TikTok Shop US product page.**
Only US product pages are recognized. Their address starts with `https://shop.tiktok.com/us/pdp/`.

**After Start collecting, it says the product page could not be reached.**
Tabs that were open before the extension was installed need one refresh. Refresh the product page, make sure the reviews are visible, then click Continue collecting.

**Collection is paused.**
The note in the panel says why. Usually TikTok wants a sign-in or a verification on the product page.

**The export button is disabled.**
Okendo and Judge.me need a valid Shopify product link. Or no review matches the current filters, so change the stars or the format.

**The interface is in the wrong language.**
It follows Chrome's language by default. Use the language menu at the bottom of the panel.

**An update needs authorization again.**
Chrome can withdraw write access to the folder. Click Authorize and continue, or choose the folder again under Update folder.

For anything else, [open an issue](https://github.com/wangliuyang6666/TKSHOP_Reviews_Export/issues/new/choose). Please do not paste real buyer reviews or store links.

## Permissions and privacy

- Collected reviews stay in your browser. Exported CSV files go only to your downloads folder.
- There is no account, no usage tracking and no server run by the author.
- The extension makes three kinds of outside requests: it reads buyer photos from TikTok's image servers to confirm they work when exporting for Okendo or Judge.me; it sends the links of photos that need converting to the open-source image service [wsrv.nl](https://wsrv.nl/); and it checks GitHub for new versions.
- It does not call TikTok's API itself. It reads the reviews that the product page you opened loads on its own.

Every permission and host is explained in [docs/privacy.md](docs/privacy.md) (Chinese).

## Disclaimer

- This is an unofficial open-source project. It is not affiliated with, endorsed by or connected to TikTok, Shopify, Okendo, Judge.me or their affiliates. Their names and trademarks belong to their owners.
- Review text and photos may be protected by copyright and by the platform's terms of service. You are responsible for confirming that you may collect, store, republish or display them, and for obtaining any permission you need.
- Many jurisdictions regulate the authenticity of consumer reviews. Do not use this tool to create, relocate or display fake or misleading reviews.
- You use this tool at your own risk. The software is provided "as is", without warranty of any kind. See [LICENSE](LICENSE).

## Contributing

Issues, ideas and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md) (Chinese).

This project is developed largely with AI coding agents. [AGENTS.md](AGENTS.md) lists the commands, the constraints that must not be broken and the actions that need a human's approval. Have your agent read it first.

## License

[MIT](LICENSE)
