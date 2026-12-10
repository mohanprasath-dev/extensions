import test from 'node:test';
import assert from 'node:assert/strict';
import { createPopupController, isNotionUrl, MODE_DESCRIPTIONS, usableUrl } from '../popup.js';

function makeElement(id, initial = {}) {
	const listeners = new Map();
	const classes = new Set(initial.classes || []);
	const attrs = new Map(Object.entries(initial.attrs || {}));
	return {
		id,
		value: initial.value ?? '',
		checked: initial.checked ?? false,
		disabled: initial.disabled ?? false,
		hidden: initial.hidden ?? false,
		textContent: initial.textContent ?? '',
		className: '',
		dataset: initial.dataset || {},
		files: initial.files || [],
		classList: {
			toggle(name, force) {
				if (force === undefined) {
					if (classes.has(name)) classes.delete(name);
					else classes.add(name);
				} else if (force) {
					classes.add(name);
				} else {
					classes.delete(name);
				}
			},
			contains: (name) => classes.has(name)
		},
		setAttribute: (k, v) => attrs.set(k, String(v)),
		getAttribute: (k) => attrs.get(k) ?? null,
		addEventListener: (type, fn) => {
			if (!listeners.has(type)) listeners.set(type, []);
			listeners.get(type).push(fn);
		},
		dispatch(type) {
			for (const fn of listeners.get(type) || []) fn();
		},
		click() {
			this.clicked = (this.clicked || 0) + 1;
			this.dispatch('click');
		},
		querySelector: () => initial.stateChild || null
	};
}

function createHarness(overrides = {}) {
	const stateChild = { textContent: '' };
	const elements = {
		'#copy-primary': makeElement('copy-primary', { stateChild }),
		'#copy-primary-title': makeElement('copy-primary-title', { textContent: 'Copy as Markdown' }),
		'#copy-primary-subtitle': makeElement('copy-primary-subtitle', {
			textContent: 'Structured headings, lists & code'
		}),
		'#operation-status': makeElement('operation-status'),
		'.page-status': makeElement('page-status'),
		'#page-status-text': makeElement('page-status-text'),
		'#extraction-mode': makeElement('extraction-mode', { value: 'main' }),
		'#mode-description': makeElement('mode-description'),
		'#deep-capture-toggle': makeElement('deep-capture-toggle', { checked: false }),
		'#import-file': makeElement('import-file'),
		'#file-picker': makeElement('file-picker'),
		'#format-markdown': makeElement('format-markdown', { dataset: { format: 'markdown' } }),
		'#format-text': makeElement('format-text', { dataset: { format: 'text' } }),
		'#support-pagecopy': makeElement('support-pagecopy', { hidden: true })
	};

	const clipboardWrites = [];
	const activeTab = overrides.tab ?? { id: 1, url: 'https://example.com/article' };
	const scriptCalls = [];

	const doc = { querySelector: (sel) => elements[sel] || null };

	const controller = createPopupController({
		doc,
		tabsApi: {
			query: async () => (activeTab ? [activeTab] : []),
			create: async () => {}
		},
		scriptingApi: overrides.scriptingApi || {
			executeScript: async (payload) => {
				scriptCalls.push(payload);
				return [
					{
						result: {
							ok: true,
							title: 'Article Title',
							blocks: [{ type: 'paragraph', text: 'Body paragraph' }],
							warnings: [],
							metadata: { blockCount: 1, codeBlockCount: 0, sectionsOpened: 0 }
						}
					}
				];
			}
		},
		clipboardApi: overrides.clipboardApi || {
			writeText: async (text) => {
				clipboardWrites.push(text);
			}
		},
		fetchApi: overrides.fetchApi || (async () => ({ ok: false, headers: { get: () => '' } })),
		extractPdfFn: overrides.extractPdfFn
	});

	controller.bindEvents();
	return { controller, doc, elements, clipboardWrites, scriptCalls, stateChild };
}

test('usableUrl and isNotionUrl validate supported protocols and Notion hosts', () => {
	assert.equal(usableUrl('https://example.com'), true);
	assert.equal(usableUrl('http://localhost:3000'), true);
	assert.equal(usableUrl('chrome://extensions'), false);
	assert.equal(usableUrl('file:///tmp/a.html'), false);

	assert.equal(isNotionUrl('https://www.notion.so/page'), true);
	assert.equal(isNotionUrl('https://team.notion.site/doc'), true);
	assert.equal(isNotionUrl('https://example.com/notion.so'), false);
});

test('init enables single copy button on valid pages and disables on chrome:// pages', async () => {
	const okHarness = createHarness({ tab: { id: 7, url: 'https://www.notion.so/test' } });
	await okHarness.controller.init();
	assert.equal(okHarness.elements['#page-status-text'].textContent, 'Notion page detected');
	assert.equal(okHarness.elements['#copy-primary'].disabled, false);

	const badHarness = createHarness({ tab: { id: 8, url: 'chrome://extensions' } });
	await badHarness.controller.init();
	assert.equal(badHarness.elements['#copy-primary'].disabled, true);
	assert.equal(badHarness.elements['.page-status'].classList.contains('unsupported'), true);
});

test('selecting format updates button label without auto-copying and invokes correct formatter', async () => {
	const { controller, elements, scriptCalls, clipboardWrites } = createHarness();
	await controller.init();

	assert.equal(elements['#copy-primary-title'].textContent, 'Copy as Markdown');

	// Switching format must NOT trigger copy automatically
	elements['#format-text'].click();
	assert.equal(elements['#copy-primary-title'].textContent, 'Copy as Plain Text');
	assert.equal(scriptCalls.length, 0);
	assert.equal(clipboardWrites.length, 0);

	// Click single button -> copies Plain Text
	elements['#extraction-mode'].value = 'entire';
	elements['#extraction-mode'].dispatch('change');
	assert.equal(elements['#mode-description'].textContent, MODE_DESCRIPTIONS.entire);
	elements['#deep-capture-toggle'].checked = true;
	await controller.copyPage();

	assert.equal(scriptCalls.length, 1);
	assert.deepEqual(scriptCalls[0].args, ['entire', { deepCapture: true }]);
	assert.equal(clipboardWrites[0], 'Article Title\n\nBody paragraph');

	// Switch back to Markdown -> updates label without auto-copying, then copies Markdown on click
	elements['#format-markdown'].click();
	assert.equal(elements['#copy-primary-title'].textContent, 'Copy as Markdown');
	assert.equal(clipboardWrites.length, 1);

	await controller.copyPage();
	assert.equal(clipboardWrites[1], '# Article Title\n\nBody paragraph');
});

test('format selection updates ARIA state and controls imported file output format', async () => {
	const { controller, elements, clipboardWrites } = createHarness();
	await controller.init();

	elements['#format-text'].click();
	assert.equal(controller.getSelectedFormat(), 'text');
	assert.equal(elements['#format-text'].getAttribute('aria-checked'), 'true');
	assert.equal(elements['#format-markdown'].getAttribute('aria-checked'), 'false');

	const csvFile = { name: 'items.csv', text: async () => 'ColA,ColB\n1,2\n' };
	await controller.importFile(csvFile);
	assert.match(clipboardWrites[0], /items\.csv\n\nColA\tColB\n1\t2/);

	elements['#format-markdown'].click();
	await controller.importFile(csvFile);
	assert.match(clipboardWrites[1], /# items\.csv\n\n\| ColA \| ColB \|/);
});

test('loading state sets aria-busy, blocks repeated clicks, and surfaces errors', async () => {
	let busyDuringClipboard = false;
	let secondClickBlocked = false;
	const harness = createHarness({
		clipboardApi: {
			writeText: async () => {
				busyDuringClipboard =
					harness.elements['#copy-primary'].getAttribute('aria-busy') === 'true' &&
					harness.stateChild.textContent === 'Copying…';
				// Attempt a repeated click while busy
				await harness.controller.copyPage();
				secondClickBlocked = true;
				throw new Error('Clipboard permission denied');
			}
		}
	});
	await harness.controller.init();
	await harness.controller.copyPage();

	assert.equal(busyDuringClipboard, true);
	assert.equal(secondClickBlocked, true);
	assert.equal(harness.scriptCalls.length, 1);
	assert.equal(harness.elements['#copy-primary'].getAttribute('aria-busy'), 'false');
	assert.equal(harness.stateChild.textContent, '');
	assert.equal(harness.elements['#operation-status'].className, 'operation-status error');
	assert.match(harness.elements['#operation-status'].textContent, /Clipboard permission denied/);
});

test('PDF tab fetch error surfaces clear fallback message', async () => {
	const harness = createHarness({
		tab: { id: 9, url: 'https://example.com/guide.pdf' },
		fetchApi: async () => ({ ok: false, headers: { get: () => 'text/html' } })
	});
	await harness.controller.init();
	await harness.controller.copyPage('text');

	assert.equal(harness.elements['#operation-status'].className, 'operation-status error');
	assert.match(harness.elements['#operation-status'].textContent, /Import PDF instead/);
});

test('importFile falls back to execCommand copy when clipboard writeText fails due to lost focus', async () => {
	let fallbackCopiedText = '';
	let textareaRemoved = false;
	const harness = createHarness({
		clipboardApi: {
			writeText: async () => {
				const err = new Error("Failed to execute 'writeText' on 'Clipboard': Document is not focused.");
				err.name = 'NotAllowedError';
				throw err;
			}
		}
	});
	const textareaMock = {
		value: '',
		style: {},
		setAttribute() {},
		focus() {},
		select() {},
		remove() {
			textareaRemoved = true;
		}
	};
	harness.doc.body = {
		appendChild(el) {
			fallbackCopiedText = el.value;
		}
	};
	harness.doc.createElement = (tag) => (tag === 'textarea' ? textareaMock : null);
	harness.doc.execCommand = (cmd) => cmd === 'copy';

	await harness.controller.init();
	await harness.controller.importFile({ name: 'notes.txt', text: async () => 'Hello from file' });

	assert.equal(textareaRemoved, true);
	assert.match(fallbackCopiedText, /Hello from file/);
	assert.equal(harness.elements['#operation-status'].className, 'operation-status success');
	assert.match(harness.elements['#operation-status'].textContent, /Copied /);
});
