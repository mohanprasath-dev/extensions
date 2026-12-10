export const SITE = {
	name: 'PageCopy',
	company: 'TaskDrift',
	domain: 'https://pagecopy.taskdrift.in',
	supportEmail: 'info.taskdrift@gmail.com',
	version: '1.1.0',
	githubRepo: 'https://github.com/mohanprasath-dev/extensions/tree/main/pagecopy',
	chromeWebStoreUrl: 'https://chromewebstore.google.com/detail/pagecopy/bdigkhoinilhilecdakkbdnanonohmef',
	titleDefault: 'PageCopy — Copy the web. Keep the structure.',
	descriptionDefault:
		'PageCopy is a local-first Chrome extension that extracts readable webpage, Notion, and local PDF content as clean Markdown or Plain Text.'
} as const;

export function getStoreUrl(): string {
	const raw = (import.meta.env.PUBLIC_CHROME_WEB_STORE_URL ?? '').trim();
	if (raw) {
		try {
			const u = new URL(raw);
			if (u.protocol === 'https:') return u.href;
		} catch {}
	}
	return SITE.chromeWebStoreUrl;
}

export function getPrimaryCta(): { label: string; href: string; external: boolean } {
	return {
		label: 'Get PageCopy',
		href: getStoreUrl(),
		external: true
	};
}
