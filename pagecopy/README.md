# PageCopy

Copy the page. Keep the structure. PageCopy is a local-first Chrome extension for copying currently rendered web content as Markdown or plain text, with Deep Capture for collapsed sections and local PDF/text file import.

## Features

- **Main Content, Entire Page, and Links Only** extraction modes
- **Deep Capture — Include collapsed content**: Temporarily expands supported native `<details>`, nested disclosures, Notion toggle blocks, and custom accordions, extracts full contents in document order, and reliably restores original disclosure states
- **First-class code extraction**: Captures inline code, `<pre>` blocks, syntax-highlighted containers (Prism, Monaco, Rouge, Highlight.js, Notion code blocks) while preserving exact indentation, line breaks, programming language metadata, and collision-resistant backtick fences
- **Dropdown option extraction**: Extracts native `<select>` options and `<optgroup>` hierarchies or custom listboxes without copying user form input
- **Rich block support**: Headings (h1–h6), paragraphs with inline code and hyperlinks, ordered and unordered nested lists, tables with escaping, blockquotes, callouts/admonitions, image alternative text, accessible open shadow roots, and same-origin frames
- **Local PDF, TXT, MD, CSV, JSON, and XML import**: Selectable text PDFs use bundled PDF.js 5.4.296 (Apache-2.0, notice in `vendor/pdfjs/LICENSE`)
- **Extraction metadata & specific warnings**: Accurate counts of blocks, code blocks, and expanded sections, with specific warnings for unsupported controls, safety limits, or virtualized regions
- **Privacy-first & local-only**: No account, remote server, telemetry, background worker, or persistent storage; page content is processed strictly in-memory during the copy operation
- **Accessible design**: Dark-mode, reduced-motion, keyboard, and screen-reader support

## Deep Capture & Supported Expanders

When **Deep Capture** is enabled:
1. **Native disclosures (`<details>`)**: Records initial open/closed states and temporarily removes grouped `name` attributes so opening one does not close sibling disclosures. Restores original disclosure states and names in reverse order after extraction or upon any error.
2. **Notion toggles**: Requires reliable structural evidence before expanding controls (`.notion-toggle-block`, toggle triangle buttons, toggle headers); explicitly rejects generic `[data-block-id]` attributes on ordinary blocks so ordinary Notion content and menus are never clicked.
3. **Custom accordions**: Detects controls with `aria-expanded="false"` having explicit `aria-controls` referencing an adjacent content panel or accordion item.
4. **Safety exclusions**: Navigation menus, tabs, toolbar controls, destructive actions, forms, dialogs, and unrecognized buttons are strictly excluded and never clicked.
5. **State restoration & error tracking**: Restores original window/container scroll positions and collapsed states in a `try ... finally` block. If any control fails to restore, the count is tracked and reported honestly in warnings rather than falsely claiming guaranteed restoration.
6. **Bounded operations**: Multi-pass expansion with configurable safety limits (up to 50 expanders and bounded wait times) to ensure responsiveness.

## Limitations

- **Browser-internal pages**: Cannot access or inject into `chrome://`, `edge://`, `about:`, or Chrome Web Store pages due to browser security restrictions.
- **Closed shadow roots & cross-origin iframes**: Content inside closed shadow roots or cross-origin iframes blocked by the Same-Origin Policy cannot be read.
- **Complex virtualized content**: For infinite-scroll or virtualized pages where DOM nodes are unmounted outside the viewport, unrendered blocks may not be present in the DOM; PageCopy detects and warns about this condition.
- **Scanned PDFs**: Image-only or scanned PDFs without selectable text require an OCR tool.

## Install and use

1. Open Google Chrome and visit `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select this `pagecopy/` directory (the folder containing `manifest.json`).
4. Pin PageCopy, open any webpage or Notion document, and click its toolbar icon.
5. Choose your mode (**Main content**, **Entire page**, or **Links only**) and toggle **Deep Capture** if you want to include collapsed sections.
6. Click **Copy as Markdown** or **Copy as Plain Text**, then paste and verify the result.

After source changes, click **Reload** for PageCopy in `chrome://extensions`, then reopen its popup.

## Development and tests

No package installation or build step is required. With Node.js installed:

```sh
cd pagecopy
npm test
```

The dependency-free tests cover:
- Formatter behavior, list nesting, table escaping, code fences, inline tokens
- Nested native `<details>` and grouped disclosures with `name` attribute
- Nested custom accordions and validated Notion toggle adapters
- Dynamic async content rendering and mutation detection
- Code blocks in collapsed sections (exact whitespace, indentation, languages)
- Unsafe link rejection (`javascript:`, etc.) and relative URL resolution
- Dropdown options and optgroups extraction
- Safety exclusions (preventing clicks on navigation, submit, tabs, or delete controls)
- State restoration after successful capture and after extraction errors
- Timeout and operation safety limits
- Manifest permissions and local asset verification

See [manual-testing.md](docs/manual-testing.md) for Chrome manual acceptance checks.

## Permissions and privacy

- `activeTab`: Temporary access to the active page only after user clicks the extension popup.
- `scripting`: Runs the collector only after a copy action is triggered.
- `clipboardWrite`: Writes the formatted text directly to the clipboard.

There are no broad host permissions, network requests, telemetry, persistent storage, or remote code. All processing happens entirely within the user's browser session.

## Repository structure

- `manifest.json`: Manifest V3 extension configuration
- `popup.html`, `popup.css`, `popup-v2.js`: Extension user interface
- `src/collect-webpage.js`: Injected DOM traversal, Deep Capture expansion, and block collector
- `src/formatters.js`: Pure Markdown and plain text formatting engine
- `src/pdf.js`: Bundled PDF.js integration and text file parsers
- `src/donation.js`: Optional Buy Me a Coffee link configuration
- `tests/`: Automated unit and integration test suite
- `docs/`: Architecture and manual QA documentation
