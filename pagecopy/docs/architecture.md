# PageCopy architecture

The MV3 manifest declares only `activeTab`, `scripting`, and `clipboardWrite`. It has no host permissions, background service worker, persistent content script, options page, or storage.

## Execution Flow

1. **Popup Initialization**: `popup.js` queries `chrome.tabs.query({ active: true, currentWindow: true })` and inspects the active URL protocol. If it is an `http:` or `https:` page, copy actions are enabled.
2. **Collector Injection**: On copy button press, `chrome.scripting.executeScript` injects `collectWebpage` into the page context.
   - Arguments passed: `[mode, { deepCapture: boolean }]`.
   - The collector is fully self-contained with no external dependencies.
3. **Deep Capture Phase** (when enabled):
   - **Native `<details>`**: Records initial `open` states and temporarily removes grouped `name` attributes so opening one does not close sibling disclosures. Dispatches `toggle` events and tracks all disclosures.
   - **Notion Toggles & Custom Accordions**: Requires reliable structural evidence before expanding controls. For Notion, verifies the element is a disclosure control within a `.notion-toggle-block` (checking triangle triggers or toggle headers) and explicitly rejects generic `[data-block-id]` attributes on ordinary blocks. For custom accordions (`aria-expanded="false"` or `data-state="closed"`), verifies `aria-controls` referencing an adjacent content panel or an enclosing accordion component.
   - **Safety Exclusions**: Strictly ignores navigation menus, toolbars, dialogs, tabs, forms, destructive buttons (delete/remove), cart/checkout, and authentication controls.
   - **Bounded Multi-Pass Wait**: Waits for dynamic DOM mutations or rendered children (bounded to 70ms per expander, with an overall cap of 50 expanders or 3500ms).
4. **Structured Traversal**:
   - Single shared document-order traversal over the rendered DOM tree without duplicating parent and child content.
   - Headings (h1–h6), paragraphs with inline code and resolved hyperlinks, bullet and numbered lists with nesting depths, code blocks with syntax highlighting and line-number stripping, tables with cell escaping, blockquotes, callouts with custom labels, native selects (optgroups and options), image captions, accessible open shadow roots, and same-origin frames.
5. **State Restoration & Error Recovery**:
   - A `try ... finally` block executes cleanup tasks to restore every opened disclosure, grouped name attributes, and window/container scroll positions in strict reverse order, even if an extraction error occurs.
   - Restoration is tracked rather than blindly guaranteed: if any disclosure or scroll position cannot be restored (e.g. due to page scripts preventing state changes), PageCopy records the affected count in `failedRestorations` and reports an honest warning to the user.
6. **Formatting & Output**:
   - `src/formatters.js` formats the structured blocks into clean Markdown or Plain Text.
   - Code blocks use dynamic fences with backtick counts that prevent collision with backticks inside the source code.
   - `navigator.clipboard.writeText` writes the output directly to the user's clipboard.
   - The popup displays character count, block count, code block count, expanded section count, and specific warnings.

## Data Structures

`collectWebpage` returns:

```javascript
{
  ok: boolean,
  title: string,
  blocks: Array<Block>,
  warnings: Array<string>,
  message: string,
  metadata: {
    blockCount: number,
    codeBlockCount: number,
    sectionsOpened: number,
    sectionsProcessed: number,
    unsupportedExpanders: number,
    failedExpansions: number,
    failedRestorations: number,
    hasLazyContent: boolean,
    hitSafetyLimit: boolean,
    durationMs: number
  }
}
```

Block types:
- `heading`: `{ type: "heading", level: 1..6, text }`
- `paragraph`: `{ type: "paragraph", text, href?, inlines? }`
- `code`: `{ type: "code", text, language }`
- `bulletList`: `{ type: "bulletList", items: [{ text, href?, inlines?, depth, number? }] }`
- `numberedList`: `{ type: "numberedList", items: [{ text, href?, inlines?, depth, number }] }`
- `table`: `{ type: "table", rows: [[string]] }`
- `quote`: `{ type: "quote", text }`
- `callout`: `{ type: "callout", label, text }`
- `toggle`: `{ type: "toggle", text, children: [Block] }`
- `caption`: `{ type: "caption", text }`
- `divider`: `{ type: "divider" }`
- `links`: `{ type: "links", items: [{ text, href, title }] }`
- `page`: `{ type: "page", number, text }` (for imported PDFs)
