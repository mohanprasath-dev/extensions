import { collectWebpage } from './src/collect-webpage.js';
import { toMarkdown, toPlainText } from './src/formatters.js';
import { extractPdf, parseTextFile } from './src/pdf.js';
import { donationUrl, validDonationUrl } from './src/donation.js';

export const MODE_DESCRIPTIONS = {
	main: 'Focuses on the primary article or page body.',
	entire: 'Includes headers, sidebars, and footer content.',
	links: 'Extracts unique links and labels only.'
};

export function usableUrl(value) {
	try {
		const u = new URL(value);
		return ['http:', 'https:'].includes(u.protocol);
	} catch {
		return false;
	}
}

export function isNotionUrl(value) {
	try {
		const u = new URL(value);
		const host = u.hostname.toLowerCase();
		return (
			['http:', 'https:'].includes(u.protocol) &&
			(host === 'notion.so' ||
				host.endsWith('.notion.so') ||
				host === 'notion.site' ||
				host.endsWith('.notion.site'))
		);
	} catch {
		return false;
	}
}

export function createPopupController(deps) {
	const {
		doc,
		tabsApi,
		scriptingApi,
		clipboardApi,
		fetchApi,
		collectFn = collectWebpage,
		extractPdfFn = extractPdf,
		parseTextFileFn = parseTextFile
	} = deps;

	const copyBtn = doc.querySelector('#copy-primary');
	const copyTitleEl = doc.querySelector('#copy-primary-title');
	const copySubtitleEl = doc.querySelector('#copy-primary-subtitle');
	const statusEl = doc.querySelector('#operation-status');
	const pageStatusEl = doc.querySelector('.page-status');
	const pageTextEl = doc.querySelector('#page-status-text');
	const modeSelect = doc.querySelector('#extraction-mode');
	const modeDescEl = doc.querySelector('#mode-description');
	const deepCaptureToggle = doc.querySelector('#deep-capture-toggle');
	const importBtn = doc.querySelector('#import-file');
	const picker = doc.querySelector('#file-picker');
	const formatMarkdownBtn = doc.querySelector('#format-markdown');
	const formatTextBtn = doc.querySelector('#format-text');
	const formatButtons = [formatMarkdownBtn, formatTextBtn].filter(Boolean);

	let activeTab = null;
	let busy = false;
	let selectedFormat = 'markdown';
	let activeActionFormat = null;

	function setStatus(text, kind = '') {
		if (!statusEl) return;
		statusEl.textContent = text;
		statusEl.className = `operation-status ${kind}`.trim();
	}

	function updateModeDescription() {
		if (!modeSelect || !modeDescEl) return;
		modeDescEl.textContent = MODE_DESCRIPTIONS[modeSelect.value] || MODE_DESCRIPTIONS.main;
	}

	function setSelectedFormat(format) {
		selectedFormat = format === 'text' ? 'text' : 'markdown';
		for (const btn of formatButtons) {
			const isMatch = btn.dataset?.format === selectedFormat;
			btn.classList.toggle('is-selected', isMatch);
			btn.setAttribute('aria-checked', String(isMatch));
		}
		if (copyTitleEl) {
			copyTitleEl.textContent = selectedFormat === 'text' ? 'Copy as Plain Text' : 'Copy as Markdown';
		}
		if (copySubtitleEl) {
			copySubtitleEl.textContent =
				selectedFormat === 'text'
					? 'Clean, unformatted readable text'
					: 'Structured headings, lists & code';
		}
	}

	function syncButtons(pageSupported) {
		if (copyBtn) {
			const isLoadingCopy = busy && (activeActionFormat === 'markdown' || activeActionFormat === 'text');
			copyBtn.disabled = !pageSupported;
			copyBtn.setAttribute('aria-busy', String(isLoadingCopy));
			copyBtn.setAttribute('aria-disabled', String(!pageSupported || busy));
			const stateLabel = copyBtn.querySelector?.('.action-state');
			if (stateLabel) {
				stateLabel.textContent = isLoadingCopy ? 'Copying…' : '';
			}
		}
		if (importBtn) {
			importBtn.disabled = busy;
			importBtn.setAttribute('aria-busy', String(busy && activeActionFormat === 'import'));
		}
		if (deepCaptureToggle) {
			deepCaptureToggle.disabled = busy;
		}
		if (modeSelect) {
			modeSelect.disabled = busy;
		}
	}

	async function copyTextToClipboard(text) {
		try {
			await clipboardApi.writeText(text);
			return;
		} catch (error) {
			const isFocusError =
				error?.name === 'NotAllowedError' ||
				/not focused/i.test(String(error?.message || ''));
			if (
				!isFocusError ||
				typeof doc.createElement !== 'function' ||
				typeof doc.execCommand !== 'function' ||
				!doc.body
			) {
				throw error;
			}
			doc.defaultView?.focus?.();
			const textarea = doc.createElement('textarea');
			textarea.value = text;
			textarea.setAttribute('readonly', '');
			textarea.style.position = 'fixed';
			textarea.style.top = '-9999px';
			textarea.style.left = '-9999px';
			textarea.style.opacity = '0';
			doc.body.appendChild(textarea);
			textarea.focus?.();
			textarea.select();
			let copied = false;
			try {
				copied = doc.execCommand('copy');
			} finally {
				textarea.remove();
			}
			if (!copied) {
				throw error;
			}
		}
	}

	async function writeToClipboard(result, format) {
		if (!result?.ok) throw new Error(result?.message || 'No readable content found.');
		const output = format === 'markdown' ? toMarkdown(result) : toPlainText(result);
		if (!output.trim()) throw new Error('No readable content found in the page.');

		setStatus('Copying to clipboard…');
		await copyTextToClipboard(output);

		const meta = result.metadata;
		let summary = `Copied ${output.length.toLocaleString()} characters`;
		if (meta?.blockCount !== undefined) {
			const details = [`${meta.blockCount.toLocaleString()} blocks`];
			if (meta.codeBlockCount) details.push(`${meta.codeBlockCount} code`);
			if (meta.sectionsOpened) details.push(`${meta.sectionsOpened} expanded`);
			summary += ` (${details.join(', ')})`;
		}
		if (result.warnings?.length) {
			summary += `. ${result.warnings.join(' ')}`;
		} else {
			summary += '.';
		}
		setStatus(summary, result.warnings?.length ? 'warning' : 'success');
		return output;
	}

	async function copyPage(format = selectedFormat) {
		if (busy || !activeTab?.id || !usableUrl(activeTab.url)) return;
		setSelectedFormat(format);
		busy = true;
		activeActionFormat = format;
		syncButtons(true);
		try {
			setStatus('Reading page content…');
			if (/\.pdf(?:$|[?#])/i.test(activeTab.url)) {
				const response = await fetchApi(activeTab.url);
				const contentType = response.headers?.get?.('content-type') || '';
				if (!response.ok || (contentType && !/(pdf|octet-stream)/i.test(contentType))) {
					throw new Error('The current tab is not a retrievable PDF. Use Import PDF instead.');
				}
				await writeToClipboard(await extractPdfFn(await response.arrayBuffer()), format);
			} else {
				const mode = modeSelect?.value || 'main';
				const deepCapture = Boolean(deepCaptureToggle?.checked);
				if (deepCapture) {
					setStatus('Expanding supported collapsed sections…');
				}
				const r = await scriptingApi.executeScript({
					target: { tabId: activeTab.id },
					func: collectFn,
					args: [mode, { deepCapture }]
				});
				const result = r?.[0]?.result;
				if (!result) {
					throw new Error('No content could be extracted from this page. Try reloading the tab.');
				}
				await writeToClipboard(result, format);
			}
		} catch (error) {
			setStatus(String(error?.message || 'Extraction or clipboard copy failed.'), 'error');
		} finally {
			busy = false;
			activeActionFormat = null;
			syncButtons(Boolean(activeTab?.id && usableUrl(activeTab.url)));
		}
	}

	async function importFile(file) {
		if (busy || !file) return;
		busy = true;
		activeActionFormat = 'import';
		syncButtons(Boolean(activeTab?.id && usableUrl(activeTab.url)));
		try {
			setStatus('Reading imported file…');
			const result = file.name.toLowerCase().endsWith('.pdf')
				? await extractPdfFn(await file.arrayBuffer())
				: parseTextFileFn(file, await file.text());
			await writeToClipboard(result, selectedFormat);
		} catch (error) {
			setStatus(String(error?.message || 'Import failed.'), 'error');
		} finally {
			busy = false;
			activeActionFormat = null;
			syncButtons(Boolean(activeTab?.id && usableUrl(activeTab.url)));
		}
	}

	async function init() {
		try {
			[activeTab] = await tabsApi.query({ active: true, currentWindow: true });
		} catch {
			activeTab = null;
		}
		const isNotion = Boolean(activeTab?.id && isNotionUrl(activeTab.url));
		const ok = Boolean(activeTab?.id && usableUrl(activeTab.url));
		if (pageStatusEl) {
			pageStatusEl.classList.toggle('supported', ok);
			pageStatusEl.classList.toggle('unsupported', !ok);
		}
		if (pageTextEl) {
			pageTextEl.textContent = isNotion
				? 'Notion page detected'
				: ok
					? 'Page ready to copy'
					: 'Open a webpage to copy content';
		}
		updateModeDescription();
		setSelectedFormat(selectedFormat);
		syncButtons(ok);
		if (!ok) {
			setStatus('Open a supported webpage or import a local file.', 'warning');
		} else {
			setStatus('Ready when you are.');
		}

		const support = validDonationUrl(donationUrl);
		if (support) {
			const supportBtn = doc.querySelector('#support-pagecopy');
			if (supportBtn) {
				supportBtn.hidden = false;
				supportBtn.addEventListener('click', () => tabsApi.create({ url: support }));
			}
		}
	}

	function bindEvents() {
		modeSelect?.addEventListener('change', updateModeDescription);
		deepCaptureToggle?.addEventListener('change', () => {
			deepCaptureToggle.setAttribute('aria-checked', String(Boolean(deepCaptureToggle.checked)));
		});
		formatMarkdownBtn?.addEventListener('click', () => setSelectedFormat('markdown'));
		formatTextBtn?.addEventListener('click', () => setSelectedFormat('text'));
		copyBtn?.addEventListener('click', () => copyPage(selectedFormat));
		importBtn?.addEventListener('click', () => picker?.click());
		picker?.addEventListener('change', async () => {
			const file = picker.files?.[0];
			picker.value = '';
			if (file) await importFile(file);
		});
	}

	return {
		init,
		bindEvents,
		copyPage,
		importFile,
		setSelectedFormat,
		getSelectedFormat: () => selectedFormat,
		isBusy: () => busy
	};
}

if (typeof document !== 'undefined' && typeof chrome !== 'undefined' && chrome.tabs) {
	const controller = createPopupController({
		doc: document,
		tabsApi: chrome.tabs,
		scriptingApi: chrome.scripting,
		clipboardApi: navigator.clipboard,
		fetchApi: (...args) => fetch(...args)
	});
	controller.bindEvents();
	controller.init();
}
