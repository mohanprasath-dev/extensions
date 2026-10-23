import { collectWebpage } from './src/collect-webpage.js';
import { toMarkdown, toPlainText } from './src/formatters.js';
import { extractPdf, parseTextFile } from './src/pdf.js';
import { donationUrl, validDonationUrl } from './src/donation.js';

const controls = [...document.querySelectorAll('.copy-action')];
const status = document.querySelector('#operation-status');
const pageStatus = document.querySelector('.page-status');
const pageText = document.querySelector('#page-status-text');
const pageIcon = document.querySelector('#page-status-icon');
const picker = document.querySelector('#file-picker');
const deepCaptureToggle = document.querySelector('#deep-capture-toggle');

let tab = null;
let busy = false;

const usable = (value) => {
	try {
		const u = new URL(value);
		return ['http:', 'https:'].includes(u.protocol);
	} catch {
		return false;
	}
};

const isNotionUrl = (value) => {
	try {
		const u = new URL(value);
		const host = u.hostname.toLowerCase();
		return (
			['http:', 'https:'].includes(u.protocol) &&
			(host === 'notion.so' || host.endsWith('.notion.so') || host === 'notion.site' || host.endsWith('.notion.site'))
		);
	} catch {
		return false;
	}
};

function message(text, kind = '') {
	status.textContent = text;
	status.className = `operation-status ${kind}`.trim();
}

function enabled(value) {
	controls.forEach((button) => {
		button.disabled = !value || busy;
	});
	const importBtn = document.querySelector('#import-file');
	if (importBtn) importBtn.disabled = busy;
	if (deepCaptureToggle) deepCaptureToggle.disabled = busy;
}

async function init() {
	try {
		[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	} catch {}
	const isNotion = Boolean(tab?.id && isNotionUrl(tab.url));
	const ok = Boolean(tab?.id && usable(tab.url));
	pageStatus.classList.toggle('supported', ok);
	pageStatus.classList.toggle('unsupported', !ok);
	pageIcon.textContent = ok ? '✓' : '!';
	pageText.textContent = isNotion ? 'Notion page detected' : ok ? 'Page ready to copy' : 'Open a webpage to copy content';
	enabled(ok);
	if (!ok) {
		message('Open a supported webpage or Notion page to get started.', 'warning');
	} else {
		message('Ready when you are.');
	}
	const support = validDonationUrl(donationUrl);
	if (support) {
		const b = document.querySelector('#support-pagecopy');
		if (b) {
			b.hidden = false;
			b.addEventListener('click', () => chrome.tabs.create({ url: support }));
		}
	}
}

async function write(result, format) {
	if (!result?.ok) throw new Error(result?.message || 'No readable content found.');
	const output = format === 'markdown' ? toMarkdown(result) : toPlainText(result);
	if (!output.trim()) throw new Error('No readable content found in the page.');

	message('Copying to clipboard…');
	await navigator.clipboard.writeText(output);

	const meta = result.metadata;
	let summary = `Copied ${output.length.toLocaleString()} characters`;
	if (meta?.blockCount !== undefined) {
		const details = [];
		details.push(`${meta.blockCount.toLocaleString()} blocks`);
		if (meta.codeBlockCount) details.push(`${meta.codeBlockCount} code`);
		if (meta.sectionsOpened) details.push(`${meta.sectionsOpened} expanded`);
		summary += ` (${details.join(', ')})`;
	}
	if (result.warnings?.length) {
		summary += `. ${result.warnings.join(' ')}`;
	} else {
		summary += '.';
	}
	message(summary, result.warnings?.length ? 'warning' : 'success');
}

async function copy(format) {
	if (busy || !tab?.id || !usable(tab.url)) return;
	busy = true;
	enabled(false);
	try {
		message('Reading page content…');
		if (/\.pdf(?:$|[?#])/i.test(tab.url)) {
			const response = await fetch(tab.url);
			if (!response.ok || !/(pdf|octet-stream)/i.test(response.headers.get('content-type') || '')) {
				throw new Error('The current tab is not a retrievable PDF. Use Import PDF instead.');
			}
			await write(await extractPdf(await response.arrayBuffer()), format);
		} else {
			const mode = document.querySelector('#extraction-mode').value;
			const deepCapture = Boolean(deepCaptureToggle?.checked);
			if (deepCapture) {
				message('Expanding supported collapsed sections…');
			}
			const r = await chrome.scripting.executeScript({
				target: { tabId: tab.id },
				func: collectWebpage,
				args: [mode, { deepCapture }]
			});
			const result = r?.[0]?.result;
			if (!result) {
				throw new Error('No content could be extracted from this page. Try reloading the tab.');
			}
			await write(result, format);
		}
	} catch (error) {
		message(String(error?.message || 'Extraction or clipboard copy failed.'), 'error');
	} finally {
		busy = false;
		enabled(Boolean(tab?.id && usable(tab.url)));
	}
}

document.querySelector('#copy-markdown').addEventListener('click', () => copy('markdown'));
document.querySelector('#copy-text').addEventListener('click', () => copy('text'));
document.querySelector('#import-file').addEventListener('click', () => picker.click());

picker.addEventListener('change', async () => {
	const file = picker.files?.[0];
	picker.value = '';
	if (!file) return;
	busy = true;
	enabled(false);
	try {
		message('Reading imported file…');
		const result = file.name.toLowerCase().endsWith('.pdf')
			? await extractPdf(await file.arrayBuffer())
			: parseTextFile(file, await file.text());
		await write(result, 'markdown');
	} catch (error) {
		message(String(error?.message || 'Import failed.'), 'error');
	} finally {
		busy = false;
		enabled(Boolean(tab?.id && usable(tab.url)));
	}
});

init();
