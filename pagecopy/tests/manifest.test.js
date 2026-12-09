import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function pngDimensions(file) {
	const data = fs.readFileSync(file);
	assert.deepEqual([...data.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
	return [data.readUInt32BE(16), data.readUInt32BE(20)];
}

test('manifest is MV3, v1.1.0, minimally permissioned and references existing files', () => {
	assert.equal(manifest.manifest_version, 3);
	assert.equal(manifest.name, 'PageCopy');
	assert.equal(manifest.version, '1.1.0');
	assert.equal(pkg.version, '1.1.0');
	assert.equal(manifest.homepage_url, 'https://pagecopy.taskdrift.in');
	assert.doesNotMatch(manifest.description, /Notion-only|copies Notion pages/i);
	assert.ok(
		manifest.description.length <= 132,
		`Manifest description must be <= 132 chars (got ${manifest.description.length})`
	);
	assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'clipboardWrite']);
	assert.equal(manifest.host_permissions, undefined);
	assert.ok(fs.existsSync(path.join(root, manifest.action.default_popup)));
	for (const icon of Object.values(manifest.icons)) {
		assert.ok(fs.existsSync(path.join(root, icon)), `Missing manifest icon: ${icon}`);
	}
	assert.equal(fs.existsSync(path.join(root, 'popup-v2.js')), false);
	assert.equal(fs.existsSync(path.join(root, 'src/collect-page.js')), false);
	assert.equal(fs.existsSync(path.join(root, 'pagecopy-0.1.0.zip')), false);
});

test('icon assets, documentation and locally bundled PDF.js assets exist', () => {
	assert.deepEqual(pngDimensions(path.join(root, 'icons/favicon-16x16.png')), [16, 16]);
	assert.deepEqual(pngDimensions(path.join(root, 'icons/favicon-32x32.png')), [32, 32]);
	assert.ok(pngDimensions(path.join(root, 'icons/apple-touch-icon.png'))[0] >= 48);
	assert.deepEqual(pngDimensions(path.join(root, 'icons/android-chrome-192x192.png')), [192, 192]);
	for (const file of [
		'assets/icon.svg',
		'README.md',
		'docs/architecture.md',
		'docs/manual-testing.md',
		'popup.js',
		'popup.html',
		'popup.css',
		'src/collect-webpage.js',
		'src/formatters.js',
		'src/pdf.js',
		'src/donation.js',
		'icons/favicon-16x16.png',
		'icons/favicon-32x32.png',
		'icons/apple-touch-icon.png',
		'icons/android-chrome-192x192.png',
		'vendor/pdfjs/pdf.min.mjs',
		'vendor/pdfjs/pdf.worker.min.mjs',
		'vendor/pdfjs/LICENSE'
	]) {
		assert.ok(fs.existsSync(path.join(root, file)), `Missing expected file: ${file}`);
	}
});
