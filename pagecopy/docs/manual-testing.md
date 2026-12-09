# Manual Chrome Acceptance Checklist

Automated tests verify DOM simulation, syntax parsing, edge cases, and state restoration. Run and record these acceptance checks after loading PageCopy unpacked in real Chrome.

## Deep Capture & Collapsed Sections

1. **Notion Page with Nested Toggles**:
   - Open a Notion page with multiple levels of nested toggles containing paragraphs, code blocks, and bullet lists.
   - Enable **Deep Capture**. Click **Copy as Markdown**.
   - Verify all nested toggle contents are present in the copied output.
   - Confirm all Notion toggles on the live page return to their original collapsed states.
2. **Native `<details>` Elements**:
   - Open a site using HTML5 `<details>` disclosures (e.g. GitHub release notes, MDN web docs).
   - Test with Deep Capture disabled: confirm collapsed sections are skipped and status announces "Collapsed sections were skipped. Enable Deep Capture to include them."
   - Test with Deep Capture enabled: confirm disclosures are opened, contents captured, and restored to closed.
3. **Custom Accordion Widgets**:
   - Open a documentation or FAQ site using custom `aria-expanded` and `aria-controls` accordions (e.g. Bootstrap/Tailwind UI/Chakra UI).
   - Verify accordions are expanded, content is extracted, and original states are restored.
   - Verify navigation hamburger menus or sidebar drawers are NOT clicked.

## Code & Structure Integrity

4. **Long Documentation Page with Code Blocks**:
   - Open a technical doc page (e.g. Node.js docs, React docs, MDN).
   - Verify indentation, leading whitespace, and newlines in `<pre>` blocks are preserved exactly.
   - Verify line numbers are not concatenated into code text.
   - Verify language identifiers (e.g., ````javascript`) are properly detected and formatted.
   - Verify code containing multiple backticks uses a longer fence that cannot accidentally terminate early.
5. **Dropdowns & Native `<select>`**:
   - Open a page with `<select>` dropdowns and `<optgroup>` groupings.
   - Verify options are listed hierarchically without exposing user-submitted form data.
6. **Large Tables**:
   - Open a page with complex multi-column tables.
   - Verify header rows and table cells align, and pipe characters inside cells are escaped (`\|`).
7. **Lazy-Loaded & Virtualized Content**:
   - Open an infinite-scrolling feed or virtualized grid.
   - Verify PageCopy extracts rendered blocks and warns: "Long or virtualized content outside the rendered page may be incomplete."
8. **Same-Origin & Cross-Origin Frames**:
   - Open a page with an accessible same-origin iframe: verify contents are captured.
   - Open a page with a cross-origin iframe (e.g. YouTube embed): verify the extension does not throw or break, skipping the inaccessible frame gracefully.
9. **Browser-Internal & Restricted Pages**:
   - Open `chrome://extensions`, `chrome://settings`, or the Chrome Web Store.
   - Verify PageCopy displays "Open a webpage to copy content" with copy actions disabled.

## Popup QA

- Verify the warm cream (`#FAF8F1`), forest green (`#214A37`), and sage (`#DDE9D9`) light theme renders cleanly without clipping.
- Test keyboard navigation (`Tab`, `Space`, `Enter`) across the mode selector, Deep Capture switch, Output Format radio buttons, copy buttons, import button, and footer links.
- Confirm focus-visible outlines are visible on every interactive control and focus is not lost during loading (`aria-busy="true"`).
- Confirm screen reader announcements on `#operation-status` (`aria-live="polite"`).
- Test PDF, TXT, MD, CSV, JSON, and XML file import under both **Markdown** and **Plain Text** output format selections.
