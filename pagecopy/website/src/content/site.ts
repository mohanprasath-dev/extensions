export const SITE = {
	name: 'PageCopy',
	company: 'TaskDrift',
	domain: 'https://pagecopy.taskdrift.in',
	supportEmail: 'info.taskdrift@gmail.com',
	version: '1.1.0',
	githubRepo: 'https://github.com/mohanprasath-dev/extensions/tree/main/pagecopy',
	titleDefault: 'PageCopy — Copy the web. Keep the structure.',
	descriptionDefault:
		'PageCopy is a local-first Chrome extension that extracts readable webpage, Notion, and local PDF content as clean Markdown or Plain Text.'
} as const;

export function getStoreUrl(): string {
	const raw = (import.meta.env.PUBLIC_CHROME_WEB_STORE_URL ?? '').trim();
	if (!raw) return '';
	try {
		const u = new URL(raw);
		return u.protocol === 'https:' ? u.href : '';
	} catch {
		return '';
	}
}

export function getPrimaryCta(): { label: string; href: string; external: boolean } {
	const storeUrl = getStoreUrl();
	if (storeUrl) {
		return {
			label: 'Get PageCopy for Chrome',
			href: storeUrl,
			external: true
		};
	}
	return {
		label: 'Get PageCopy',
		href: '/docs/#installation',
		external: false
	};
}
