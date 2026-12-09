import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { extractPdf, parseTextFile } from '../src/pdf.js';
import { toMarkdown, toPlainText } from '../src/formatters.js';

const root = path.resolve(import.meta.dirname, '..');

test('parseTextFile handles TXT, MD, and XML files', () => {
	for (const ext of ['txt', 'md', 'xml']) {
		const res = parseTextFile({ name: `sample.${ext}` }, `Hello ${ext}`);
		assert.equal(res.ok, true);
		assert.equal(res.title, `sample.${ext}`);
		assert.deepEqual(res.blocks, [{ type: 'paragraph', text: `Hello ${ext}` }]);
		assert.deepEqual(res.warnings, []);
	}
});

test('parseTextFile formats JSON cleanly and rejects malformed JSON', () => {
	const res = parseTextFile({ name: 'data.json' }, '{"a":1,"b":[2]}');
	assert.equal(res.ok, true);
	assert.equal(res.blocks[0].type, 'code');
	assert.equal(res.blocks[0].language, 'json');
	assert.match(toMarkdown(res), /```json\n\{\n  "a": 1,/);
	assert.match(toPlainText(res), /"a": 1/);

	assert.throws(() => parseTextFile({ name: 'bad.json' }, '{bad'), /malformed/i);
});

test('parseTextFile parses CSV into table rows with warning', () => {
	const res = parseTextFile({ name: 'table.csv' }, 'Name,Role\nAda,Engineer\n');
	assert.equal(res.ok, true);
	assert.equal(res.blocks[0].type, 'table');
	assert.deepEqual(res.blocks[0].rows, [
		['Name', 'Role'],
		['Ada', 'Engineer']
	]);
	assert.ok(res.warnings.length > 0);
	assert.match(toMarkdown(res), /\| Name \| Role \|/);
	assert.match(toPlainText(res), /Ada\tEngineer/);
});

test('parseTextFile rejects unsupported file extensions', () => {
	assert.throws(
		() => parseTextFile({ name: 'archive.zip' }, 'binary'),
		/Unsupported file type/i
	);
});

test('extractPdf rejects invalid PDF data cleanly', async () => {
	globalThis.DOMMatrix ??= class DOMMatrix {};
	await assert.rejects(() => extractPdf(new TextEncoder().encode('not a pdf').buffer));
});

test('bundled PDF.js version matches 5.4.296 and Apache-2.0 license exists', () => {
	const pdfMin = fs.readFileSync(path.join(root, 'vendor/pdfjs/pdf.min.mjs'), 'utf8');
	const license = fs.readFileSync(path.join(root, 'vendor/pdfjs/LICENSE'), 'utf8');
	assert.match(pdfMin, /pdfjsVersion\s*=\s*5\.4\.296/);
	assert.match(license, /Apache License/);
});
