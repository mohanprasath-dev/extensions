# PageCopy

Copy the page. Keep the structure. PageCopy is a local-first Chrome extension by TaskDrift for copying rendered webpage content and local documents as clean Markdown or Plain Text.

- **Website:** https://pagecopy.taskdrift.in *(planned; website project not yet built)*
- **Support:** info.taskdrift@gmail.com
- **Version:** 1.1.0

## Features

- **Main Content, Entire Page, and Links Only** capture scopes with live scope descriptions
- **Deep Capture — Reveal collapsed sections before capturing**: Temporarily expands supported native `<details>`, nested disclosures, Notion toggle blocks, `aria-expanded="false"` accordions, and `data-state="closed"` accordions, extracts full contents in document order, and restores original disclosure and scroll states
- **Output Format selector & single dynamic Copy button**: Choose **Markdown** or **Plain Text**; the primary button updates to **Copy as Markdown** or **Copy as Plain Text** and applies the selected format to both webpage captures and imported files
- **First-class code extraction**: Captures inline code, `<pre>` blocks, and syntax-highlighted containers (Prism, Monaco, Rouge, Highlight.js, Notion code blocks) while preserving indentation, line breaks, language metadata, and collision-resistant backtick fences
- **Dropdown option extraction**: Extracts native `<select>` options and `<optgroup>` hierarchies or custom listboxes without copying user form input
- **Rich block support**: Headings (h1–h6), paragraphs with inline code and hyperlinks, ordered and unordered nested lists, tables with escaping, blockquotes, callouts/admonitions, image alternative text, accessible open shadow roots, and same-origin frames
- **Local PDF, TXT, MD, CSV, JSON, and XML import**: Selectable text PDFs use locally bundled PDF.js 5.4.296 (Apache-2.0, notice in `vendor/pdfjs/LICENSE`)
- **Privacy-first & local-only**: No account, remote server, telemetry, background worker, or persistent storage; page content is processed in-memory in the browser session during the copy operation
- **Accessible editorial UI**: Warm cream & forest green light theme, keyboard navigation, `:focus-visible` indicators, `aria-busy` loading states, and `aria-live="polite"` status announcements

## Deep Capture & Supported Expanders

When **Deep Capture** is enabled:
1. **Native disclosures (`<details>`)**: Records initial open/closed states and temporarily removes grouped `name` attributes so opening one does not close sibling disclosures. Restores original disclosure states and names in reverse order after extraction or upon any error.
2. **Notion toggles**: Requires structural evidence before expanding controls (`.notion-toggle-block`, toggle triangle buttons, toggle headers); explicitly rejects generic `[data-block-id]` attributes on ordinary blocks so ordinary Notion content and menus are never clicked.
3. **Custom accordions**: Detects controls with `aria-expanded="false"` or `data-state="closed"` validated by `identifyCustomExpander()` (referencing an explicit `aria-controls` panel or enclosing accordion item).
4. **Safety exclusions**: Navigation menus, tabs, toolbar controls, destructive actions, forms, dialogs, and unrecognized buttons are excluded and never clicked.
5. **State restoration & error tracking**: Restores original window/container scroll positions and collapsed states in a `try ... finally` block, reporting any restoration failures in warnings.
6. **Bounded operations**: Multi-pass expansion with safety limits (up to 50 expanders and 3,500ms).

## Limitations

- **Browser-internal pages**: Cannot access or inject into `chrome://`, `edge://`, `about:`, or Chrome Web Store pages due to browser security restrictions.
- **Closed shadow roots & cross-origin iframes**: Content inside closed shadow roots or cross-origin iframes blocked by the Same-Origin Policy cannot be read.
- **Complex virtualized content**: For infinite-scroll or virtualized pages where DOM nodes are unmounted outside the viewport, unrendered blocks may not be present in the DOM; PageCopy detects and warns about this condition.
- **Scanned PDFs**: Image-only or scanned PDFs without selectable text require an OCR tool.
- **Cross-origin PDF tabs**: Active-tab `.pdf` URLs blocked by CORS cannot be fetched directly from the popup; download the PDF and use **Import PDF or text file**.

## Install and use

1. Open Google Chrome and visit `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this `pagecopy/` directory (the folder containing `manifest.json`).
4. Pin PageCopy, open any webpage or Notion document, and click its toolbar icon.
5. Choose your **Capture** scope (**Main Content**, **Entire Page**, or **Links Only**), toggle **Deep Capture** if needed, and select **Markdown** or **Plain Text** under **Output Format**.
6. Click **Copy as Markdown** / **Copy as Plain Text**, or use **Import PDF or text file**.

## Development and tests

No package installation or build step is required. With Node.js installed:

```sh
cd pagecopy
npm test
```

## Production packaging

Build and validate the Chrome Web Store release archive using the explicit runtime allowlist:

```sh
cd pagecopy
npm run package
```

This generates `dist/PageCopy-v1.1.0-chrome-web-store.zip` and `dist/PageCopy-v1.1.0-chrome-web-store.zip.sha256` (ignored by Git via `.gitignore`), extracts the archive into a temporary directory, verifies `manifest.json`, icons, and the PDF.js worker, and ensures tests, docs, and concept art are excluded.

## Permissions and privacy

- `activeTab`: Temporary access to the active page only after the user clicks the extension popup.
- `scripting`: Runs the collector only after a copy action is triggered.
- `clipboardWrite`: Writes the formatted text directly to the clipboard.

There are no broad host permissions, network requests, telemetry, persistent storage, or remote code. All processing happens locally within the user's browser session.

## Repository structure

- `manifest.json`: Manifest V3 extension configuration (`1.1.0`)
- `popup.html`, `popup.css`, `popup.js`: Extension user interface and controller
- `src/`: `collect-webpage.js`, `formatters.js`, `pdf.js`, `donation.js`
- `vendor/pdfjs/`: Locally bundled PDF.js `5.4.296` and Apache-2.0 `LICENSE`
- `icons/`: Extension runtime icons (`favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `android-chrome-192x192.png`)
- `scripts/package.mjs`: Chrome Web Store allowlist packager and archive validator
- `tests/`: Automated unit and integration test suite
- `docs/`: Architecture, manual QA documentation, and preserved design references
- `PageCopy_Complete_Asset_Library/`: Preserved original brand and illustration assets
