import test from 'node:test';
import assert from 'node:assert/strict';
import { collectWebpage } from '../src/collect-webpage.js';
import { toMarkdown, toPlainText } from '../src/formatters.js';
import { createTestDOM, MockElement } from './test-dom.js';

test('1. Nested native <details> elements are expanded, captured, and restored', async () => {
	const html = `
		<main>
			<h1>Disclosure Test</h1>
			<details id="outer">
				<summary>Outer Summary</summary>
				<p>Outer text content</p>
				<details id="inner">
					<summary>Inner Summary</summary>
					<p>Inner text content</p>
				</details>
			</details>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const outer = document.getElementById('outer');
		const inner = document.getElementById('inner');
		assert.equal(outer.open, false);
		assert.equal(inner.open, false);

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 2);
		assert.equal(result.metadata.sectionsProcessed, 2);

		// Verify restoration after capture
		assert.equal(outer.open, false);
		assert.equal(inner.open, false);

		const md = toMarkdown(result);
		assert.match(md, /Outer Summary/);
		assert.match(md, /Outer text content/);
		assert.match(md, /Inner Summary/);
		assert.match(md, /Inner text content/);
	} finally {
		teardown();
	}
});

test('2. Grouped native disclosures with name attribute using real browser mutual-exclusion semantics', async () => {
	const html = `
		<main>
			<details name="faq" id="faq1" open><summary>Q1</summary><p>A1</p></details>
			<details name="faq" id="faq2"><summary>Q2</summary><p>A2</p></details>
			<details name="faq" id="faq3"><summary>Q3</summary><p>A3</p></details>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const d1 = document.getElementById('faq1');
		const d2 = document.getElementById('faq2');
		const d3 = document.getElementById('faq3');
		assert.equal(d1.open, true);
		assert.equal(d2.open, false);
		assert.equal(d3.open, false);

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 2);

		// Original states must be restored: d1 open, d2 & d3 closed, name restored on all
		assert.equal(d1.open, true, 'd1 was originally open and must remain open');
		assert.equal(d2.open, false, 'd2 was originally closed and must be closed');
		assert.equal(d3.open, false, 'd3 was originally closed and must be closed');
		assert.equal(d1.getAttribute('name'), 'faq');
		assert.equal(d2.getAttribute('name'), 'faq');
		assert.equal(d3.getAttribute('name'), 'faq');

		const textOutput = toPlainText(result);
		assert.match(textOutput, /Q1/);
		assert.match(textOutput, /A1/);
		assert.match(textOutput, /Q2/);
		assert.match(textOutput, /A2/);
		assert.match(textOutput, /Q3/);
		assert.match(textOutput, /A3/);
	} finally {
		teardown();
	}
});

test('3. Nested custom accordions with aria-controls and aria-expanded', async () => {
	const html = `
		<main>
			<h1>Accordions</h1>
			<div class="accordion-item">
				<button id="btn1" aria-expanded="false" aria-controls="panel1">Header 1</button>
				<div id="panel1" role="region" class="accordion-panel">
					<p>Content panel 1</p>
					<div class="accordion-item">
						<button id="btn2" aria-expanded="false" aria-controls="panel2">Sub Header 2</button>
						<div id="panel2" role="region" class="accordion-panel">
							<p>Nested content 2</p>
						</div>
					</div>
				</div>
			</div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const btn1 = document.getElementById('btn1');
		const btn2 = document.getElementById('btn2');

		btn1.addEventListener('click', () => {
			const exp = btn1.getAttribute('aria-expanded') === 'true';
			btn1.setAttribute('aria-expanded', exp ? 'false' : 'true');
		});
		btn2.addEventListener('click', () => {
			const exp = btn2.getAttribute('aria-expanded') === 'true';
			btn2.setAttribute('aria-expanded', exp ? 'false' : 'true');
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 2);

		assert.equal(btn1.getAttribute('aria-expanded'), 'false');
		assert.equal(btn2.getAttribute('aria-expanded'), 'false');

		const md = toMarkdown(result);
		assert.match(md, /Header 1/);
		assert.match(md, /Content panel 1/);
		assert.match(md, /Sub Header 2/);
		assert.match(md, /Nested content 2/);
	} finally {
		teardown();
	}
});

test('4. Notion toggle detection requires explicit toggle structure and rejects generic data-block-id blocks', async () => {
	const html = `
		<main class="notion-page-content">
			<!-- Ordinary Notion paragraph with an options button -->
			<div class="notion-text-block" data-block-id="ordinary-block-1">
				<p>Ordinary Notion paragraph</p>
				<button id="ordinary-btn" role="button" aria-expanded="false" class="notion-block-menu">Block Options</button>
			</div>

			<!-- Ordinary Notion callout with comment button -->
			<div class="notion-callout-block" data-block-id="ordinary-block-2">
				<button id="comment-btn" role="button" aria-expanded="false" class="notion-comment-btn">Comments</button>
			</div>

			<!-- Legitimate Notion toggle block -->
			<div class="notion-toggle-block" data-block-id="toggle-block-3">
				<div class="notion-toggle-header">
					<button id="valid-toggle-btn" role="button" aria-expanded="false" class="notion-toggle-triangle">▶</button>
					<span>Toggle Title</span>
				</div>
				<div class="notion-toggle-content">
					<p>Inside legitimate Notion toggle</p>
				</div>
			</div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		let ordinaryClicked = false;
		let commentClicked = false;
		let validToggleClicked = false;

		document.getElementById('ordinary-btn').addEventListener('click', () => {
			ordinaryClicked = true;
		});
		document.getElementById('comment-btn').addEventListener('click', () => {
			commentClicked = true;
		});
		const toggleBtn = document.getElementById('valid-toggle-btn');
		toggleBtn.addEventListener('click', () => {
			validToggleClicked = true;
			const exp = toggleBtn.getAttribute('aria-expanded') === 'true';
			toggleBtn.setAttribute('aria-expanded', exp ? 'false' : 'true');
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);

		// Assert that ordinary Notion blocks with data-block-id were NEVER clicked
		assert.equal(ordinaryClicked, false, 'Ordinary Notion block button must never be clicked');
		assert.equal(commentClicked, false, 'Ordinary Notion comment button must never be clicked');
		assert.equal(validToggleClicked, true, 'Valid Notion toggle button must be clicked');

		// Assert that toggle was restored to collapsed
		assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');

		const md = toMarkdown(result);
		assert.match(md, /Ordinary Notion paragraph/);
		assert.match(md, /Toggle Title/);
		assert.match(md, /Inside legitimate Notion toggle/);
	} finally {
		teardown();
	}
});

test('5. Nested Notion toggles with code blocks inside', async () => {
	const html = `
		<main class="notion-page-content">
			<div class="notion-toggle-block" data-block-id="t1">
				<div class="notion-toggle-header">
					<button id="t1-btn" class="notion-toggle-triangle" aria-expanded="false">▶</button>
					<span>Outer Toggle</span>
				</div>
				<div class="notion-toggle-content">
					<pre class="language-js" data-language="javascript">
const outer = 1;
					</pre>
					<div class="notion-toggle-block" data-block-id="t2">
						<div class="notion-toggle-header">
							<button id="t2-btn" class="notion-toggle-triangle" aria-expanded="false">▶</button>
							<span>Inner Toggle</span>
						</div>
						<div class="notion-toggle-content">
							<pre class="language-python" data-language="python">
def inner():
    # 4-space indent
    return 42
							</pre>
						</div>
					</div>
				</div>
			</div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const t1Btn = document.getElementById('t1-btn');
		const t2Btn = document.getElementById('t2-btn');

		t1Btn.addEventListener('click', () => {
			const exp = t1Btn.getAttribute('aria-expanded') === 'true';
			t1Btn.setAttribute('aria-expanded', exp ? 'false' : 'true');
		});
		t2Btn.addEventListener('click', () => {
			const exp = t2Btn.getAttribute('aria-expanded') === 'true';
			t2Btn.setAttribute('aria-expanded', exp ? 'false' : 'true');
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 2);
		assert.equal(result.metadata.codeBlockCount, 2);

		assert.equal(t1Btn.getAttribute('aria-expanded'), 'false');
		assert.equal(t2Btn.getAttribute('aria-expanded'), 'false');

		const md = toMarkdown(result);
		assert.match(md, /Outer Toggle/);
		assert.match(md, /```javascript/);
		assert.match(md, /const outer = 1;/);
		assert.match(md, /Inner Toggle/);
		assert.match(md, /```python/);
		assert.match(md, /    return 42/);
	} finally {
		teardown();
	}
});

test('6. Content rendered dynamically only after expansion (async DOM mutation)', async () => {
	const html = `
		<main>
			<h1>Async Accordion</h1>
			<button id="async-btn" aria-expanded="false" aria-controls="async-panel">Load Details</button>
			<div id="async-panel" role="region" class="accordion-content"></div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const btn = document.getElementById('async-btn');
		const panel = document.getElementById('async-panel');

		btn.addEventListener('click', () => {
			const exp = btn.getAttribute('aria-expanded') === 'true';
			btn.setAttribute('aria-expanded', exp ? 'false' : 'true');
			if (!exp) {
				const p = document.createElement('p');
				p.textContent = 'Loaded asynchronously after click';
				panel.appendChild(p);
			} else {
				panel.childNodes = [];
			}
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 1);
		assert.equal(btn.getAttribute('aria-expanded'), 'false');

		const md = toMarkdown(result);
		assert.match(md, /Loaded asynchronously after click/);
	} finally {
		teardown();
	}
});

test('7. Code blocks in collapsed sections preserve whitespace, language, and indentation', async () => {
	const html = `
		<main>
			<details id="code-details">
				<summary>Code Example</summary>
				<pre class="language-python" data-language="python">
def calculate(a, b):
    # Intentional 4-space indent
    result = a + b
    return result
				</pre>
			</details>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.codeBlockCount, 1);

		const md = toMarkdown(result);
		assert.match(md, /```python/);
		assert.match(md, /def calculate\(a, b\):/);
		assert.match(md, /    result = a \+ b/);
	} finally {
		teardown();
	}
});

test('8. Inline code and code containing backticks', async () => {
	const html = `
		<main>
			<p>Here is <code>x = 10;</code> inline code.</p>
			<pre><code>const template = \`Hello \${name}\`;</code></pre>
			<pre><code>\`\`\`
embedded fence
\`\`\`</code></pre>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main', { deepCapture: false });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.codeBlockCount, 2);

		const md = toMarkdown(result);
		assert.match(md, /`x = 10;`/);
		assert.match(md, /````/);
		assert.match(md, /embedded fence/);
	} finally {
		teardown();
	}
});

test('9. Hyperlinks in expanded sections with safe resolution and unsafe scheme rejection', async () => {
	const html = `
		<main>
			<details>
				<summary>Links</summary>
				<p>Safe link: <a href="/docs/guide">Documentation</a></p>
				<p>External link: <a href="https://example.org">External</a></p>
				<p>Unsafe link: <a href="javascript:alert(1)">Click Me</a></p>
			</details>
		</main>
	`;
	const { teardown } = createTestDOM(html, 'https://example.com/start');
	try {
		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);

		const md = toMarkdown(result);
		assert.match(md, /\[Documentation\]\(https:\/\/example\.com\/docs\/guide\)/);
		assert.match(md, /\[External\]\(https:\/\/example\.org\/\)/);
		assert.ok(!md.includes('javascript:alert'));
		assert.match(md, /Click Me/);
	} finally {
		teardown();
	}
});

test('10. Links-only mode with Deep Capture extracts links inside collapsed sections and restores disclosures', async () => {
	const html = `
		<main>
			<a href="https://example.com/visible">Visible Link</a>
			<details id="details-link">
				<summary>More Links</summary>
				<a href="https://example.com/inside-details">Details Link</a>
			</details>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const d = document.getElementById('details-link');
		assert.equal(d.open, false);

		const result = await collectWebpage('links', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.blocks[0].type, 'links');

		const md = toMarkdown(result);
		assert.match(md, /https:\/\/example\.com\/visible/);
		assert.match(md, /https:\/\/example\.com\/inside-details/);

		// Assert restoration in links mode
		assert.equal(d.open, false, 'Details must be restored in links mode');
	} finally {
		teardown();
	}
});

test('11. Dropdown option extraction (native select and optgroups without user form value)', async () => {
	const html = `
		<main>
			<h2>Select Options</h2>
			<select id="country-select">
				<optgroup label="North America">
					<option value="us">United States</option>
					<option value="ca">Canada</option>
				</optgroup>
				<optgroup label="Europe">
					<option value="uk">United Kingdom</option>
					<option value="de" disabled>Germany (Disabled)</option>
				</optgroup>
				<option value="other">Other Country</option>
			</select>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main');
		assert.equal(result.ok, true);

		const md = toMarkdown(result);
		assert.match(md, /- \[North America\]/);
		assert.match(md, /  - United States/);
		assert.match(md, /  - Canada/);
		assert.match(md, /- \[Europe\]/);
		assert.match(md, /  - United Kingdom/);
		assert.ok(!md.includes('Germany (Disabled)'));
		assert.match(md, /- Other Country/);
	} finally {
		teardown();
	}
});

test('12. Duplicate prevention: container and child nodes are traversed cleanly without duplication', async () => {
	const html = `
		<main>
			<div class="card">
				<h2>Card Header</h2>
				<p>Card description text.</p>
				<ul>
					<li>Bullet 1</li>
					<li>Bullet 2</li>
				</ul>
			</div>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main');
		assert.equal(result.ok, true);

		const textOutput = toPlainText(result);
		const occurrences = textOutput.split('Card Header').length - 1;
		assert.equal(occurrences, 1, 'Card Header must appear exactly once');
		const descOccurrences = textOutput.split('Card description text.').length - 1;
		assert.equal(descOccurrences, 1, 'Card description must appear exactly once');
	} finally {
		teardown();
	}
});

test('13. Unsupported controls that must NOT be clicked', async () => {
	const html = `
		<main>
			<nav role="navigation">
				<button id="nav-btn" aria-expanded="false">Nav Menu</button>
			</nav>
			<div role="toolbar">
				<button id="tool-btn" aria-expanded="false">Tools</button>
			</div>
			<div role="tablist">
				<button id="tab-btn" role="tab" aria-expanded="false">Tab 1</button>
			</div>
			<form>
				<button id="submit-btn" type="submit" aria-expanded="false">Submit</button>
			</form>
			<button id="delete-btn" aria-label="Delete item" aria-expanded="false">Delete</button>
			<button id="unsupported-btn" aria-expanded="false">Generic Unlabeled</button>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		let clicked = false;
		for (const b of document.querySelectorAll('button')) {
			b.addEventListener('click', () => {
				clicked = true;
			});
		}

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(clicked, false, 'No dangerous or unsupported button should be clicked');
		assert.ok(result.metadata.unsupportedExpanders > 0);
		assert.ok(result.warnings.some((w) => w.includes('custom collapsed section(s) could not be safely opened')));
	} finally {
		teardown();
	}
});

test('14. Scroll position is preserved and restored after capture', async () => {
	const html = `
		<main>
			<h1>Scroll Test</h1>
			<details id="scroll-details">
				<summary>Expand</summary>
				<p>Content</p>
			</details>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		globalThis.window.scrollTo(0, 450);
		assert.equal(globalThis.window.scrollY, 450);

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);

		// Assert scroll position was restored
		assert.equal(globalThis.window.scrollY, 450, 'Window scrollY must be restored after capture');
	} finally {
		teardown();
	}
});

test('15. Timeout and operation safety limits', async () => {
	const html = `
		<main>
			<details><summary>D1</summary><p>P1</p></details>
			<details><summary>D2</summary><p>P2</p></details>
			<details><summary>D3</summary><p>P3</p></details>
			<details><summary>D4</summary><p>P4</p></details>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main', { deepCapture: true, maxExpanders: 2 });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 2);
		assert.equal(result.metadata.hitSafetyLimit, true);
		assert.ok(result.warnings.some((w) => w.includes('Deep Capture reached the safety limit')));
	} finally {
		teardown();
	}
});

test('16. Restoration after extraction errors occurs reliably', async () => {
	const html = `
		<main>
			<details id="error-details">
				<summary>Summary</summary>
				<p>Details body</p>
			</details>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const d = document.getElementById('error-details');
		assert.equal(d.open, false);

		const originalTitle = document.title;
		Object.defineProperty(document, 'title', {
			get() {
				throw new Error('Simulated DOM failure');
			},
			configurable: true
		});

		await assert.rejects(async () => {
			await collectWebpage('main', { deepCapture: true });
		});

		assert.equal(d.open, false, 'Details must be restored even if an error is thrown during extraction');

		Object.defineProperty(document, 'title', {
			value: originalTitle,
			configurable: true,
			writable: true
		});
	} finally {
		teardown();
	}
});

test('17. Restoration failure warning is emitted when collapse fails', async () => {
	const html = `
		<main>
			<button id="broken-btn" aria-expanded="false" aria-controls="broken-panel">Broken Accordion</button>
			<div id="broken-panel" role="region" class="accordion-content">
				<p>Some text</p>
			</div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const btn = document.getElementById('broken-btn');
		let clickCount = 0;
		btn.addEventListener('click', () => {
			clickCount++;
			if (clickCount === 1) {
				btn.setAttribute('aria-expanded', 'true');
			}
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.failedRestorations, 1);
		assert.ok(result.warnings.some((w) => w.includes('Could not restore original collapsed state')));
	} finally {
		teardown();
	}
});

test('18. Pages with no disclosure widgets report cleanly without warnings', async () => {
	const html = `
		<main>
			<h1>Clean Article</h1>
			<p>Standard paragraph without any disclosures.</p>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 0);
		assert.equal(result.metadata.unsupportedExpanders, 0);
		assert.equal(result.warnings.length, 0);
	} finally {
		teardown();
	}
});

test('19. Accessible open shadow roots are traversed', async () => {
	const html = `
		<main>
			<h1>Web Component Host</h1>
			<div id="wc-host"></div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const host = document.getElementById('wc-host');
		const shadow = new MockElement('div');
		const shadowP = new MockElement('p');
		shadowP.textContent = 'Inside open shadow root';
		shadow.appendChild(shadowP);
		host.shadowRoot = shadow;

		const result = await collectWebpage('main');
		assert.equal(result.ok, true);

		const md = toMarkdown(result);
		assert.match(md, /Inside open shadow root/);
	} finally {
		teardown();
	}
});

test('20. Accessible same-origin frames are traversed', async () => {
	const html = `
		<main>
			<h1>Outer Document</h1>
			<iframe id="inner-frame"></iframe>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const iframe = document.getElementById('inner-frame');
		const frameDoc = {
			body: new MockElement('body')
		};
		const frameP = new MockElement('p');
		frameP.textContent = 'Text inside same-origin iframe';
		frameDoc.body.appendChild(frameP);
		iframe.contentDocument = frameDoc;

		const result = await collectWebpage('main');
		assert.equal(result.ok, true);

		const md = toMarkdown(result);
		assert.match(md, /Text inside same-origin iframe/);
	} finally {
		teardown();
	}
});

test('21. Tables, callouts, and image captions are extracted accurately', async () => {
	const html = `
		<main>
			<div class="callout"><span class="callout-title">Warning</span>Dangerous operation ahead</div>
			<table>
				<tr><th>Key</th><th>Value</th></tr>
				<tr><td>Host</td><td>localhost</td></tr>
			</table>
			<figure>
				<img alt="Architecture Diagram" src="/arch.png">
				<figcaption>System Architecture</figcaption>
			</figure>
		</main>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main');
		assert.equal(result.ok, true);

		const md = toMarkdown(result);
		assert.match(md, /> \*\*Warning:\*\* Dangerous operation ahead/);
		assert.match(md, /\| Key \| Value \|/);
		assert.match(md, /\| Host \| localhost \|/);
		assert.match(md, /Architecture Diagram/);
		assert.match(md, /System Architecture/);
	} finally {
		teardown();
	}
});

test('22. Entire-page mode includes header, main, and footer content', async () => {
	const html = `
		<html>
			<body>
				<header><h1>Site Brand</h1></header>
				<main><p>Article body</p></main>
				<footer><p>Copyright 2026</p></footer>
			</body>
		</html>
	`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('entire');
		assert.equal(result.ok, true);

		const md = toMarkdown(result);
		assert.match(md, /Site Brand/);
		assert.match(md, /Article body/);
		assert.match(md, /Copyright 2026/);
	} finally {
		teardown();
	}
});

test('23. Empty or malformed DOM returns informative failure', async () => {
	const html = `<main></main>`;
	const { teardown } = createTestDOM(html);
	try {
		const result = await collectWebpage('main');
		assert.equal(result.ok, false);
		assert.match(result.message, /No readable content found/);
	} finally {
		teardown();
	}
});

test('24. Real Notion DOM structure: scroller, heading blocks, and toggles without synthetic classes', async () => {
	const html = `
		<div class="notion-app-inner">
			<div class="notion-frame">
				<div class="notion-scroller vertical">
					<div class="notion-page-content">
						<div class="notion-header-block" data-block-id="header-1">
							<div data-content-editable-leaf="true">Notion Page Title</div>
						</div>
						<div class="notion-selectable" data-block-id="block-para-1">
							<div data-content-editable-leaf="true">Introductory text in Notion.</div>
						</div>
						<div class="notion-selectable" data-block-id="block-toggle-1">
							<div style="display: flex;">
								<div id="notion-real-trigger" role="button" aria-expanded="false" tabindex="0">
									<svg viewBox="0 0 100 100" class="triangle"><polygon points="5.9,88.2 50,11.8 94.1,88.2"></polygon></svg>
								</div>
								<div data-content-editable-leaf="true">Real Notion Toggle Header</div>
							</div>
							<div id="notion-real-panel" class="notion-toggle-content" style="display: none;">
								<div class="notion-selectable" data-block-id="block-nested-code">
									<pre><code class="language-javascript">console.log("Notion toggle code");</code></pre>
								</div>
							</div>
						</div>
					</div>
				</div>
			</div>
		</div>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const trigger = document.getElementById('notion-real-trigger');
		const panel = document.getElementById('notion-real-panel');
		trigger.addEventListener('click', () => {
			const exp = trigger.getAttribute('aria-expanded') === 'true';
			trigger.setAttribute('aria-expanded', exp ? 'false' : 'true');
			panel.style.display = exp ? 'none' : 'block';
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(result.metadata.sectionsOpened, 1);
		assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'Trigger must be restored to collapsed');

		const md = toMarkdown(result);
		assert.match(md, /# Notion Page Title/);
		assert.match(md, /Introductory text in Notion\./);
		assert.match(md, /Real Notion Toggle Header/);
		assert.match(md, /console\.log\("Notion toggle code"\);/);
	} finally {
		teardown();
	}
});

test('25. Public Notion site: excludes topbar noise, captures all sections from scrolled state, and restores scroll position', async () => {
	const html = `
		<div class="notion-scroller vertical">
			<div class="notion-topbar">
				<a href="#main" class="notion-skip-to-content">Skip to content</a>
				<div>Problem Statement Analysis Toolkit - Universal Edition</div>
				<button class="notion-topbar-action-btn">Get Notion free</button>
			</div>
			<div class="notion-page-content">
				<h1 class="notion-header-block" data-block-id="b-title">Problem Statement Analysis Toolkit - Universal Edition</h1>
				<div class="notion-callout-block" data-block-id="b-callout">Why are you looking at this toolkit...</div>
				<div class="notion-header-block" data-block-id="b-sec1">1. The Master Prompt (Full PS Analysis)</div>
				<p data-block-id="b-p1">Here is the master prompt to paste into AI.</p>
				<div class="notion-code-block" data-block-id="b-code1">
					<pre><code class="language-markdown"># Master Prompt Code Block Content</code></pre>
				</div>
				<div class="notion-header-block" data-block-id="b-sec2">2. The SWOT Prompt</div>
				<p data-block-id="b-p2">Run this SWOT analysis next.</p>
				<div class="notion-code-block" data-block-id="b-code2">
					<pre><code class="language-markdown"># SWOT Code Block Content</code></pre>
				</div>
				<div class="notion-header-block" data-block-id="b-sec5">5. Post-Action: Pre-Commitment Checklist</div>
				<div data-block-id="b-item1">1. Scope Reality</div>
				<div data-block-id="b-item5">5. Judge Readiness</div>
				<div data-block-id="b-item6">6. Team Alignment</div>
				<div class="notion-header-block" data-block-id="b-sec6">6. Worked Example Prompt</div>
				<p data-block-id="b-p6">Condense into a one page case study.</p>
			</div>
		</div>
	`;
	const { document, teardown } = createTestDOM(html, 'https://harvest-english-1be.notion.site/Problem-Statement-Analysis-Toolkit-Universal-Edition-3aa474fce1668069821cf1f65a8d2b80?pvs=25#main');
	try {
		const scroller = document.querySelector('.notion-scroller');
		scroller.scrollTop = 2500;
		scroller.scrollHeight = 8000;
		scroller.clientHeight = 1000;

		const result = await collectWebpage('main');
		assert.equal(result.ok, true);

		// Verify scroll position was restored
		assert.equal(scroller.scrollTop, 2500, 'Scroller position must be restored after collection');

		const md = toMarkdown(result);

		// Verify topbar noise is NOT present
		assert.doesNotMatch(md, /Skip to content/);
		assert.doesNotMatch(md, /Get Notion free/);

		// Verify all sections from top to bottom ARE present
		assert.match(md, /# Problem Statement Analysis Toolkit - Universal Edition/);
		assert.match(md, /Why are you looking at this toolkit/);
		assert.match(md, /# 1\. The Master Prompt/);
		assert.match(md, /# Master Prompt Code Block Content/);
		assert.match(md, /# 2\. The SWOT Prompt/);
		assert.match(md, /# SWOT Code Block Content/);
		assert.match(md, /# 5\. Post-Action: Pre-Commitment Checklist/);
		assert.match(md, /1\. Scope Reality/);
		assert.match(md, /5\. Judge Readiness/);
		assert.match(md, /6\. Team Alignment/);
		assert.match(md, /# 6\. Worked Example Prompt/);
		assert.match(md, /Condense into a one page case study\./);
	} finally {
		teardown();
	}
});

test('26. Custom accordions using data-state="closed" expand, capture, and restore safely', async () => {
	const html = `
		<nav>
			<button id="nav-menu-btn" data-state="closed" aria-controls="nav-panel">Menu</button>
			<div id="nav-panel" hidden><p>Menu item</p></div>
		</nav>
		<main>
			<div class="accordion-item">
				<button id="radix-btn" data-state="closed" aria-controls="radix-panel">FAQ Question</button>
				<div id="radix-panel" class="accordion-content" hidden>
					<p>Hidden FAQ answer inside data-state accordion.</p>
				</div>
			</div>
		</main>
	`;
	const { document, teardown } = createTestDOM(html);
	try {
		const navBtn = document.getElementById('nav-menu-btn');
		const radixBtn = document.getElementById('radix-btn');
		const radixPanel = document.getElementById('radix-panel');
		let navClicked = false;

		navBtn.addEventListener('click', () => {
			navClicked = true;
		});
		radixBtn.addEventListener('click', () => {
			const isOpen = radixBtn.getAttribute('data-state') === 'open';
			radixBtn.setAttribute('data-state', isOpen ? 'closed' : 'open');
			radixPanel.hidden = isOpen;
		});

		const result = await collectWebpage('main', { deepCapture: true });
		assert.equal(result.ok, true);
		assert.equal(navClicked, false, 'Nav control with data-state="closed" must not be clicked');
		assert.equal(result.metadata.sectionsOpened, 1);
		assert.equal(radixBtn.getAttribute('data-state'), 'closed', 'Accordion must be restored to closed');
		assert.equal(radixPanel.hidden, true);
		assert.match(toMarkdown(result), /Hidden FAQ answer inside data-state accordion\./);
	} finally {
		teardown();
	}
});

test('27. Resolves relative image/link URLs, preserves parent code language tags, and handles cross-origin iframes', async () => {
	const html = `
		<main>
			<h1>API Reference</h1>
			<p>Read the <a href="/docs/intro">intro</a>.</p>
			<img alt="Diagram" src="/assets/diagram.png">
			<div class="highlight highlight-source-python"><pre><code>print("hi")</code></pre></div>
			<iframe title="Embedded Sheet" src="https://docs.google.com/spreadsheets/d/123"></iframe>
		</main>
	`;
	const { document, teardown } = createTestDOM(html, 'https://example.com/blog/post');
	try {
		const iframe = document.querySelector('iframe');
		Object.defineProperty(iframe, 'contentDocument', {
			get() {
				throw new Error('SecurityError');
			}
		});
		const result = await collectWebpage('main');
		assert.equal(result.ok, true);
		assert.equal(result.url, 'https://example.com/blog/post');

		const md = toMarkdown(result);
		assert.match(md, /Source: https:\/\/example\.com\/blog\/post/);
		assert.match(md, /\[intro\]\(https:\/\/example\.com\/docs\/intro\)/);
		assert.match(md, /!\[Diagram\]\(https:\/\/example\.com\/assets\/diagram\.png\)/);
		assert.match(md, /```python\nprint\("hi"\)\n```/);
		assert.match(md, /\[Embedded Sheet\]\(https:\/\/docs\.google\.com\/spreadsheets\/d\/123\)/);
		assert.ok(result.warnings.some((w) => /cross-origin/i.test(w)));
	} finally {
		teardown();
	}
});

test('28. Canvas-rendered Google Docs returns a clear actionable message', async () => {
	const html = `
		<main>
			<div class="kix-appview-editor">
				<canvas class="kix-canvas-tile-content"></canvas>
			</div>
		</main>
	`;
	const { teardown } = createTestDOM(html, 'https://docs.google.com/document/d/abc/edit');
	try {
		const result = await collectWebpage('main');
		assert.equal(result.ok, false);
		assert.match(result.message, /canvas rendering/i);
		assert.match(result.message, /Download \(\.txt\)/i);
	} finally {
		teardown();
	}
});
