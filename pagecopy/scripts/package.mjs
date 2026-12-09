import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const version = manifest.version;

const ALLOWLIST = [
	'manifest.json',
	'popup.html',
	'popup.css',
	'popup.js',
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
];

for (const rel of ALLOWLIST) {
	const full = path.join(root, rel);
	if (!fs.existsSync(full)) {
		throw new Error(`Allowlisted runtime file missing: ${rel}`);
	}
}

const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const zipName = `PageCopy-v${version}-chrome-web-store.zip`;
const zipPath = path.join(distDir, zipName);
const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pagecopy-stage-'));
const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pagecopy-verify-'));

try {
	for (const rel of ALLOWLIST) {
		const dest = path.join(stageDir, rel);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(path.join(root, rel), dest);
	}

	if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

	if (process.platform === 'win32') {
		execFileSync(
			'powershell.exe',
			[
				'-NoProfile',
				'-Command',
				`Compress-Archive -Path '${stageDir}\\*' -DestinationPath '${zipPath}' -CompressionLevel Optimal`
			],
			{ stdio: 'inherit' }
		);
		execFileSync(
			'powershell.exe',
			[
				'-NoProfile',
				'-Command',
				`Expand-Archive -Path '${zipPath}' -DestinationPath '${verifyDir}' -Force`
			],
			{ stdio: 'inherit' }
		);
	} else {
		execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: stageDir, stdio: 'inherit' });
		execFileSync('unzip', ['-q', zipPath, '-d', verifyDir], { stdio: 'inherit' });
	}

	// Validate extracted archive
	const extractedManifest = JSON.parse(fs.readFileSync(path.join(verifyDir, 'manifest.json'), 'utf8'));
	assert.equal(extractedManifest.manifest_version, 3);
	assert.equal(extractedManifest.version, version);
	assert.ok(fs.existsSync(path.join(verifyDir, extractedManifest.action.default_popup)));
	for (const icon of Object.values(extractedManifest.icons)) {
		assert.ok(fs.existsSync(path.join(verifyDir, icon)), `Missing extracted icon: ${icon}`);
	}
	assert.ok(
		fs.existsSync(path.join(verifyDir, 'vendor/pdfjs/pdf.worker.min.mjs')),
		'Missing extracted PDF.js worker'
	);

	// Ensure no excluded files leaked into the archive
	for (const forbidden of ['tests', 'docs', 'PageCopy_Complete_Asset_Library', 'node_modules', 'popup-v2.js']) {
		assert.equal(fs.existsSync(path.join(verifyDir, forbidden)), false, `Forbidden entry in zip: ${forbidden}`);
	}

	const hash = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
	fs.writeFileSync(`${zipPath}.sha256`, `${hash}  ${zipName}\n`, 'utf8');

	const sizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
	console.log(`Created & verified: dist/${zipName} (${sizeKb} KB)`);
	console.log(`SHA-256: ${hash}`);
} finally {
	fs.rmSync(stageDir, { recursive: true, force: true });
	fs.rmSync(verifyDir, { recursive: true, force: true });
}
