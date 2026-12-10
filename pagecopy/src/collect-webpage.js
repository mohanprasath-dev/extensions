// Self-contained injected collector. Arguments are passed through chrome.scripting.
export async function collectWebpage(mode = 'main', options = {}) {
	const startTime = Date.now();
	const deepCapture = Boolean(options?.deepCapture);
	const maxExpanders = Math.max(1, Math.min(200, Number(options?.maxExpanders) || 50));
	const maxWaitMs = Math.max(500, Math.min(10000, Number(options?.maxWaitMs) || 3500));

	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

	// Resolves relative URLs safely against the element's document base and blocks unsafe protocols.
	const safeUrl = (href, contextNode) => {
		try {
			const base =
				contextNode?.ownerDocument?.baseURI ||
				contextNode?.ownerDocument?.location?.href ||
				location.href;
			const u = new URL(href, base);
			return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : '';
		} catch {
			return '';
		}
	};

	// Checks if an element is currently rendered and visible to the user.
	const shown = (node) => {
		if (!(node instanceof Element)) return false;
		if (node.hidden || (node !== document.body && node !== document.documentElement && node.getAttribute('aria-hidden') === 'true') || node.closest('[inert], script, style, template, noscript')) return false;
		try {
			const s = getComputedStyle(node);
			if (s.display === 'none' || s.visibility === 'hidden') return false;
		} catch {}
		return true;
	};

	// Normalizes non-code text by cleaning non-breaking spaces and excessive blank lines.
	const cleanText = (node) =>
		(node?.innerText || node?.textContent || '')
			.replace(/\u00a0/g, ' ')
			.replace(/\r\n?/g, '\n')
			.replace(/\n{3,}/g, '\n\n')
			.trim();

	// Select the extraction root based on mode.
	let root = null;
	const ignoredSelector =
		mode === 'entire'
			? 'head, script, style, template, noscript, [inert]'
			: 'head, nav, aside, [role="navigation"], [role="banner"], [role="toolbar"], [role="menubar"], [role="menu"], [role="dialog"], [role="alertdialog"], .notion-topbar, [class*="notion-topbar"], .notion-sidebar, [class*="notion-sidebar"], [class*="notion-help-button"], a[href="#main"], [class*="skip-to-content"], script, style, template, noscript, [inert]';

	if (mode === 'entire') {
		root = document.body || document.documentElement;
	} else {
		const notionPageContent = document.querySelector(
			'[data-page-content], [class*="notion-page-content"], .notion-page-content'
		);
		const notionRoot =
			notionPageContent ||
			document
				.querySelector('main[role="main"], main, [data-content-editable-leaf]')
				?.closest('main, [role="main"], [data-page-content], [class*="notion-page-content"]');
		const candidates = [
			...(notionRoot ? [notionRoot] : []),
			...document.querySelectorAll(
				'main, article, [role="main"], [data-page-content], [class*="notion-page-content"], [class*="notion-scroller"]'
			)
		];
		root = candidates.find(shown) || document.body || document.documentElement;
	}

	if (
		typeof location !== 'undefined' &&
		location.hostname === 'docs.google.com' &&
		location.pathname.startsWith('/document/') &&
		document.querySelector('canvas.kix-canvas-tile-content') &&
		!document.querySelector('.kix-lineview-content')?.textContent?.trim()
	) {
		return {
			ok: false,
			title: document.title ? document.title.replace(/\s*[-–|]\s*Google Docs\s*$/i, '').trim() : '',
			url: location.href,
			blocks: [],
			warnings: [],
			message:
				'Google Docs uses canvas rendering so text is not in the DOM. Use File → Download (.txt) and import it, or enable Screen Reader Support in Tools → Accessibility.',
			metadata: {
				blockCount: 0,
				codeBlockCount: 0,
				sectionsOpened: 0,
				sectionsProcessed: 0,
				unsupportedExpanders: 0,
				failedExpansions: 0,
				failedRestorations: 0,
				hasLazyContent: false,
				hitSafetyLimit: false,
				durationMs: Date.now() - startTime
			}
		};
	}

	if (!root || !shown(root)) {
		return {
			ok: false,
			title: '',
			blocks: [],
			warnings: [],
			message: 'No readable rendered content is available.',
			metadata: {
				blockCount: 0,
				codeBlockCount: 0,
				sectionsOpened: 0,
				sectionsProcessed: 0,
				unsupportedExpanders: 0,
				failedExpansions: 0,
				failedRestorations: 0,
				hasLazyContent: false,
				hitSafetyLimit: false,
				durationMs: 0
			}
		};
	}

	const scroller =
		(root && root.closest?.('.notion-scroller, [class*="notion-scroller"]')) ||
		document.querySelector?.('.notion-scroller, [class*="notion-scroller"]') ||
		document.scrollingElement ||
		document.documentElement ||
		document.body;

	// Record original scroll position to restore state upon completion or failure.
	const origScrollX = typeof window !== 'undefined' ? (window.scrollX ?? window.pageXOffset ?? 0) : 0;
	const origScrollY = typeof window !== 'undefined' ? (window.scrollY ?? window.pageYOffset ?? 0) : 0;
	const origScrollerTop = scroller && typeof scroller.scrollTop === 'number' ? scroller.scrollTop : 0;
	const origScrollerLeft = scroller && typeof scroller.scrollLeft === 'number' ? scroller.scrollLeft : 0;
	const origRootScrollTop = root && typeof root.scrollTop === 'number' ? root.scrollTop : 0;
	const origRootScrollLeft = root && typeof root.scrollLeft === 'number' ? root.scrollLeft : 0;

	// Deep Capture state tracking.
	const cleanupTasks = [];
	let sectionsOpened = 0;
	let sectionsProcessed = 0;
	let unsupportedExpanders = 0;
	let failedExpansions = 0;
	let failedRestorations = 0;
	let crossOriginFramesSkipped = 0;
	let hitSafetyLimit = false;

	// Register scroll restoration task (LIFO: runs after disclosures are collapsed back).
	cleanupTasks.push(() => {
		try {
			if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
				window.scrollTo(origScrollX, origScrollY);
			}
			if (scroller) {
				if (typeof scroller.scrollTop === 'number' && scroller.scrollTop !== origScrollerTop) {
					scroller.scrollTop = origScrollerTop;
					try {
						scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
					} catch {}
				}
				if (typeof scroller.scrollLeft === 'number' && scroller.scrollLeft !== origScrollerLeft) {
					scroller.scrollLeft = origScrollerLeft;
				}
			}
			if (root && root !== scroller) {
				if (typeof root.scrollTop === 'number' && root.scrollTop !== origRootScrollTop) {
					root.scrollTop = origRootScrollTop;
				}
				if (typeof root.scrollLeft === 'number' && root.scrollLeft !== origRootScrollLeft) {
					root.scrollLeft = origRootScrollLeft;
				}
			}
		} catch {
			failedRestorations++;
		}
	});

	// Check for Notion or virtualized scrolling containers
	const isNotionPage = Boolean(
		document.querySelector?.(
			'.notion-app-inner, .notion-scroller, [class*="notion-page-content"], [class*="notion-scroller"]'
		)
	);
	const isVirtualized =
		isNotionPage ||
		Boolean(document.querySelector?.('[data-virtualized], [class*="virtualized" i]')) ||
		(scroller &&
			typeof scroller.scrollHeight === 'number' &&
			scroller.scrollHeight > (scroller.clientHeight || 800) * 1.8);

	// Helper to scroll scroller and dispatch scroll events for React virtualized lists
	const setScrollerPos = async (pos) => {
		if (!scroller) return;
		if (typeof scroller.scrollTop === 'number') scroller.scrollTop = pos;
		try {
			scroller.dispatchEvent(new Event('scroll', { bubbles: true }));
		} catch {}
		if (typeof window !== 'undefined') {
			if (typeof window.scrollTo === 'function') window.scrollTo(0, pos);
			try {
				window.dispatchEvent(new Event('scroll'));
			} catch {}
		}
		await sleep(130);
	};

	// If page is virtualized and was scrolled down, scroll back to the top so all top blocks are rendered
	if (isVirtualized && scroller && (origScrollerTop > 0 || origScrollY > 0)) {
		try {
			await setScrollerPos(0);
		} catch {}
	}

	// Determine if a control is dangerous or unrelated (navigation, form actions, auth, deletion, tabs).
	function isExcludedControl(el) {
		if (
			el.closest(
				'nav, [role="navigation"], header, [role="banner"], footer, [role="contentinfo"], aside, [role="complementary"], [role="toolbar"], [role="menubar"], [role="menu"], [role="dialog"], [role="alertdialog"], form, [role="search"], [role="tablist"], .notion-topbar, [class*="notion-topbar"], .notion-sidebar, [class*="notion-sidebar"]'
			)
		) {
			return true;
		}
		const tag = el.tagName.toLowerCase();
		if (tag === 'input' || tag === 'select' || tag === 'textarea') return true;
		const type = (el.getAttribute('type') || '').toLowerCase();
		if (['submit', 'reset', 'file'].includes(type)) return true;
		const role = (el.getAttribute('role') || '').toLowerCase();
		if (['tab', 'menuitem', 'option', 'radio', 'checkbox', 'switch'].includes(role)) return true;
		const popup = (el.getAttribute('aria-haspopup') || '').toLowerCase();
		if (['menu', 'dialog', 'listbox', 'tree', 'true'].includes(popup)) return true;

		const label = (el.getAttribute('aria-label') || el.title || el.className || el.id || '').toLowerCase();
		if (
			/(\b|_|-)(delete|remove|destroy|cart|checkout|buy|login|signup|auth|dark-mode|theme|cookie|dismiss|close)(\b|_|-)/i.test(
				label
			)
		) {
			return true;
		}
		if (tag === 'a') {
			const href = el.getAttribute('href') || '';
			if (href && !href.startsWith('#') && !href.startsWith('javascript:')) return true;
		}
		return false;
	}

	// Identify custom accordions or Notion toggles with high structural confidence.
	// [data-block-id] alone is NEVER treated as sufficient evidence of a toggle.
	function identifyCustomExpander(el) {
		if (isExcludedControl(el)) return null;

		// Reject controls that open menus or dialogs
		if (
			el.matches?.(
				'[aria-haspopup="menu"], [aria-haspopup="true"], [aria-haspopup="dialog"], [role="menuitem"], [role="option"]'
			)
		) {
			return null;
		}

		// Signal 1: explicit aria-controls relationship to a content region
		const controlsId = el.getAttribute('aria-controls');
		if (controlsId) {
			const target = document.getElementById(controlsId);
			if (target && root.contains(target)) {
				const targetRole = target.getAttribute('role') || '';
				const targetClass = (target.className || '').toLowerCase();
				if (
					targetRole === 'region' ||
					/accordion|collapse|panel|content|body|details|toggle/.test(targetClass) ||
					target === el.nextElementSibling ||
					target === el.parentElement?.nextElementSibling
				) {
					return { type: 'aria-controls', control: el, panel: target };
				}
			}
		}

		// Signal 2: validated Notion toggle block
		// Ordinary Notion blocks also have data-block-id; require explicit toggle structure:
		// either explicit toggle classes OR a [data-block-id] block containing a toggle trigger
		// (a button or role="button" with a triangle SVG or toggle arrow, and not a popup menu).
		const notionBlock = el.closest('[data-block-id], .notion-toggle-block, [class*="toggle-block" i]');
		if (notionBlock && root.contains(notionBlock)) {
			const isExplicitToggleBlock = notionBlock.matches?.(
				'.notion-toggle-block, [class*="notion-toggle" i], [class*="toggle-block" i]'
			);
			const hasTriangle =
				el.matches?.(
					'.notion-toggle-triangle, [class*="toggle-triangle" i], [class*="triangle" i], [aria-label*="toggle" i]'
				) ||
				Boolean(el.querySelector?.('svg.triangle, svg[class*="triangle" i], [class*="triangle" i], polygon')) ||
				Boolean(el.closest?.('.notion-toggle-header, [class*="toggle-header" i]'));

			if (isExplicitToggleBlock || hasTriangle) {
				const panel =
					notionBlock.querySelector?.('.notion-toggle-content, [class*="toggle-content" i]') ||
					notionBlock;
				return { type: 'notion', control: el, panel };
			}
		}

		// Signal 3: standard accordion item structure
		const accordionItem = el.closest('.accordion-item, [data-accordion-item], .accordion');
		if (accordionItem) {
			const panel = accordionItem.querySelector(
				'.accordion-collapse, .accordion-body, .accordion-content, [role="region"]'
			);
			if (panel && (accordionItem.contains(el) || el.nextElementSibling === panel)) {
				return { type: 'accordion', control: el, panel };
			}
		}

		return null;
	}

	// Bounded waiting for an expanded panel's DOM mutation or rendered children.
	function waitForContent(panel, maxMs = 70) {
		return new Promise((resolve) => {
			if (!panel) {
				setTimeout(resolve, maxMs);
				return;
			}
			let finished = false;
			const timer = setTimeout(() => {
				if (!finished) {
					finished = true;
					if (observer) observer.disconnect();
					resolve();
				}
			}, maxMs);

			let observer = null;
			if (typeof MutationObserver !== 'undefined') {
				observer = new MutationObserver(() => {
					if (!finished) {
						finished = true;
						clearTimeout(timer);
						observer.disconnect();
						resolve();
					}
				});
				try {
					observer.observe(panel, { childList: true, subtree: true, characterData: true });
				} catch {
					clearTimeout(timer);
					resolve();
				}
			}
		});
	}

	// Perform deep capture expansion if requested.
	if (deepCapture) {
		// Record initial state and names of all details elements in root
		const initialDetails = [...root.querySelectorAll('details')].filter(shown);
		const detailsStateMap = new Map();
		for (const d of initialDetails) {
			detailsStateMap.set(d, {
				wasOpen: d.open,
				origName: d.getAttribute('name')
			});
		}

		// Temporarily remove name attributes on grouped details so opening does not close siblings
		for (const d of initialDetails) {
			if (d.getAttribute('name') !== null) {
				d.removeAttribute('name');
			}
		}

		// Cleanup handler for details: restores exact initial open states and names
		cleanupTasks.push(() => {
			for (const [d, state] of detailsStateMap) {
				try {
					d.open = state.wasOpen;
					if (state.origName !== null) {
						d.setAttribute('name', state.origName);
					}
					if (d.open !== state.wasOpen) {
						failedRestorations++;
					}
				} catch {
					failedRestorations++;
				}
			}
		});

		let pass = 0;
		const maxPasses = 4;
		while (pass < maxPasses && Date.now() - startTime < maxWaitMs && sectionsOpened < maxExpanders) {
			let expandedInThisPass = 0;

			// 1. Native HTML <details> elements
			const closedDetails = [...root.querySelectorAll('details')].filter((d) => !d.open && shown(d));
			for (const d of closedDetails) {
				if (sectionsOpened >= maxExpanders || Date.now() - startTime >= maxWaitMs) {
					hitSafetyLimit = true;
					break;
				}
				if (!detailsStateMap.has(d)) {
					detailsStateMap.set(d, {
						wasOpen: false,
						origName: d.getAttribute('name')
					});
					if (d.getAttribute('name') !== null) {
						d.removeAttribute('name');
					}
				}

				d.open = true;
				d.dispatchEvent(new Event('toggle'));
				sectionsOpened++;
				sectionsProcessed++;
				expandedInThisPass++;
			}

			// 2. Custom controls with aria-expanded="false" or data-state="closed"
			const candidateExpanders = [
				...root.querySelectorAll('[aria-expanded="false"], [data-state="closed"]')
			].filter(shown);
			for (const el of candidateExpanders) {
				if (sectionsOpened >= maxExpanders || Date.now() - startTime >= maxWaitMs) {
					hitSafetyLimit = true;
					break;
				}
				const info = identifyCustomExpander(el);
				if (info) {
					const ctrl = info.control;
					const hadAriaExpanded = ctrl.getAttribute('aria-expanded') === 'false';
					const hadDataStateClosed = ctrl.getAttribute('data-state') === 'closed';
					cleanupTasks.push(async () => {
						try {
							const isExpanded =
								ctrl.getAttribute('aria-expanded') === 'true' ||
								ctrl.getAttribute('data-state') === 'open';
							if (isExpanded) {
								ctrl.click();
								await sleep(25);
								const failedAria = hadAriaExpanded && ctrl.getAttribute('aria-expanded') !== 'false';
								const failedDataState = hadDataStateClosed && ctrl.getAttribute('data-state') !== 'closed';
								if (failedAria || failedDataState) {
									failedRestorations++;
								}
							}
						} catch {
							failedRestorations++;
						}
					});

					try {
						ctrl.click();
						sectionsOpened++;
						await waitForContent(info.panel, 70);
						sectionsProcessed++;
						expandedInThisPass++;
						if (isVirtualized && scroller && typeof scroller.scrollTop === 'number' && scroller.scrollTop > 0) {
							scroller.scrollTop = 0;
						}
					} catch {
						failedExpansions++;
					}
				} else if (!isExcludedControl(el)) {
					unsupportedExpanders++;
				}
			}

			pass++;
			if (expandedInThisPass === 0) break;
			await sleep(35);
		}
	}

	// Content Extraction Phase: extract in document order with zero duplication.
	const blocks = [];
	const warnings = [];
	const consumed = new Set();
	const consumedBlockIds = new Set();

	// Recursively mark all descendants as consumed to prevent duplicate parent/child extraction.
	function markSubtreeConsumed(el) {
		if (!el || !(el instanceof Element)) return;
		consumed.add(el);
		const bid = el.getAttribute?.('data-block-id');
		if (bid) consumedBlockIds.add(bid);
		if (el.children) {
			for (let i = 0; i < el.children.length; i++) {
				markSubtreeConsumed(el.children[i]);
			}
		}
	}

	// Detect code programming language from data attributes, class names, or parent wrappers.
	function detectLanguage(el) {
		const codeChild = el.querySelector('code');
		const candidates = [el, codeChild, el.parentElement].filter(Boolean);
		for (const candidate of candidates) {
			const explicit =
				candidate.dataset?.language ||
				candidate.getAttribute?.('data-language') ||
				candidate.getAttribute?.('data-lang') ||
				candidate.getAttribute?.('data-code-language') ||
				candidate.getAttribute?.('data-prism-language') ||
				candidate.getAttribute?.('data-shiki-language');
			if (explicit) return explicit.toLowerCase().trim();
		}

		const className = candidates.map((c) => c.className || '').join(' ');
		const m =
			className.match(/(?:language|lang)-([a-z0-9_+-]+)/i) ||
			className.match(/brush:\s*([a-z0-9_+-]+)/i) ||
			className.match(/highlight-source-([a-z0-9_+-]+)/i) ||
			className.match(/\bhljs\s+(?!ln\b|line\b)([a-z0-9_+-]+)/i);
		if (m) return m[1].toLowerCase().trim();
		return '';
	}

	// Extract code text preserving indentation and line breaks, stripping line numbers.
	function extractCodeText(el) {
		const codeChild = el.querySelector('code');
		const target = codeChild || el;
		let clone = null;
		try {
			clone = target.cloneNode(true);
			for (const ln of clone.querySelectorAll(
				'.line-numbers, .line-number, .lineno, .blob-num, [aria-hidden="true"]'
			)) {
				if (/^\s*\d+\s*$/.test(ln.textContent || '')) ln.remove();
			}
		} catch {
			clone = target;
		}
		const raw = clone.textContent ?? '';
		return raw.replace(/\r\n?/g, '\n');
	}

	// Parse inline child nodes into structured tokens (text, inline code, hyperlinks).
	function parseInlineNodes(nodes) {
		const inlines = [];
		for (const node of nodes) {
			if (node.nodeType === 3) {
				const val = node.textContent.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
				if (val) inlines.push({ type: 'text', text: val });
			} else if (node.nodeType === 1) {
				const tag = node.tagName.toLowerCase();
				if (tag === 'code' || tag === 'kbd' || tag === 'samp') {
					inlines.push({ type: 'code', text: node.textContent ?? '' });
				} else if (tag === 'a') {
					const href = safeUrl(node.getAttribute('href') || node.href, node);
					const linkLabel =
						node.textContent?.trim() || node.getAttribute('aria-label') || node.title || 'Link';
					if (href) {
						inlines.push({ type: 'link', text: linkLabel, href });
					} else {
						inlines.push({ type: 'text', text: linkLabel });
					}
				} else if (tag === 'br') {
					inlines.push({ type: 'text', text: '\n' });
				} else if (['strong', 'b', 'em', 'i', 'span', 'mark', 'small', 'sub', 'sup'].includes(tag)) {
					const nested = parseInlineNodes(node.childNodes);
					inlines.push(...nested);
				} else {
					const t = cleanText(node);
					if (t) inlines.push({ type: 'text', text: t });
				}
			}
		}
		return inlines;
	}

	// Elements that are inherently inline and should not trigger container splitting.
	function isInlineElement(el) {
		if (el.shadowRoot) return false;
		if (
			el.matches?.(
				'.callout, [role="alert"], [role="note"], .admonition, .alert, .notion-callout-block, .highlight, .code-block'
			)
		) {
			return false;
		}
		const tag = el.tagName.toLowerCase();
		return [
			'a',
			'b',
			'strong',
			'i',
			'em',
			'span',
			'code',
			'kbd',
			'samp',
			'small',
			'sub',
			'sup',
			'mark',
			'br',
			'q',
			'abbr',
			'cite',
			'time',
			'data'
		].includes(tag);
	}

	// Check whether an element contains block-level elements or is a composite container.
	function hasBlockChildren(el) {
		const children = el.children;
		if (!children || !children.length) return false;
		for (let i = 0; i < children.length; i++) {
			if (!isInlineElement(children[i])) return true;
		}
		return false;
	}

	// Extract nested list items preserving depth and numbering.
	function extractListItems(listEl, currentDepth = 0) {
		const isOrdered = listEl.tagName === 'OL';
		const items = [];
		let itemIndex = 1;
		for (const li of listEl.children) {
			if (li.tagName !== 'LI' || !shown(li)) continue;

			const inlineNodes = [];
			const childLists = [];
			for (const child of li.childNodes) {
				if (child instanceof Element && (child.tagName === 'UL' || child.tagName === 'OL')) {
					childLists.push(child);
				} else {
					inlineNodes.push(child);
				}
			}

			const inlines = parseInlineNodes(inlineNodes);
			const liText = inlines.map((i) => i.text).join('').trim() || cleanText(li);
			const anchor = li.querySelector('a[href]');
			const href = anchor ? safeUrl(anchor.getAttribute('href') || anchor.href, anchor) : '';

			items.push({
				text: liText,
				href,
				inlines: inlines.length ? inlines : undefined,
				depth: currentDepth,
				number: isOrdered ? itemIndex++ : undefined
			});

			for (const nestedList of childLists) {
				items.push(...extractListItems(nestedList, currentDepth + 1));
			}
		}
		return items;
	}

	// Main structured traversal function.
	function traverse(node, targetArray) {
		if (!node || !(node instanceof Element)) return;
		if (consumed.has(node) || !shown(node) || node.closest(ignoredSelector)) return;

		// Deduplicate across virtualized scroll sweeps by block ID if present
		const blockId = node.getAttribute?.('data-block-id');
		if (blockId && consumedBlockIds.has(blockId)) return;

		const tag = node.tagName.toLowerCase();

		// Skip-to-content accessibility navigation links
		if (
			tag === 'a' &&
			((node.getAttribute?.('href') || '') === '#main' ||
				node.matches?.('[class*="skip-to-content" i]'))
		) {
			markSubtreeConsumed(node);
			return;
		}

		// Check for open shadow root on this element
		if (node.shadowRoot) {
			const shadowChildren = node.shadowRoot.children || node.shadowRoot.childNodes || [];
			for (const child of shadowChildren) {
				traverse(child, targetArray);
			}
			markSubtreeConsumed(node);
			return;
		}

		// 1. Headings (h1 - h6, ARIA heading, Notion heading block)
		let headingLevel = 0;
		if (/^h[1-6]$/.test(tag)) {
			headingLevel = Number(tag[1]);
		} else if (node.getAttribute?.('role') === 'heading') {
			const lvl = Number(node.getAttribute('aria-level'));
			headingLevel = lvl >= 1 && lvl <= 6 ? lvl : 2;
		} else if (
			node.matches?.('.notion-header-block, [class*="notion-header-block"], [class*="notion-h1-block"]')
		) {
			headingLevel = 1;
		} else if (
			node.matches?.('.notion-sub_header-block, [class*="notion-sub_header-block"], [class*="notion-h2-block"]')
		) {
			headingLevel = 2;
		} else if (
			node.matches?.(
				'.notion-sub_sub_header-block, [class*="notion-sub_sub_header-block"], [class*="notion-h3-block"]'
			)
		) {
			headingLevel = 3;
		}

		if (headingLevel > 0) {
			const hText = cleanText(node);
			if (hText) {
				targetArray.push({ type: 'heading', level: headingLevel, text: hText });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 2. Code blocks (<pre> or recognized code container)
		if (
			tag === 'pre' ||
			node.matches?.(
				'.highlight, .monaco-editor, .code-block, .codeblock, [data-language], .notion-code-block, [class*="notion-code-block"]'
			)
		) {
			const codeText = extractCodeText(node);
			const lang = detectLanguage(node);
			targetArray.push({ type: 'code', text: codeText, language: lang });
			markSubtreeConsumed(node);
			return;
		}

		// 3. Tables
		if (tag === 'table') {
			const rows = [...node.rows].map((row) => [...row.cells].map((cell) => cleanText(cell)));
			if (rows.length) {
				targetArray.push({ type: 'table', rows });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 4. Quotes
		if (tag === 'blockquote') {
			const qText = cleanText(node);
			if (qText) {
				targetArray.push({ type: 'quote', text: qText });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 5. Callouts / Admonitions
		if (
			node.matches?.(
				'.callout, [role="alert"], [role="note"], .admonition, .alert, .notion-callout-block, [class*="notion-callout-block"]'
			)
		) {
			const titleEl = node.querySelector?.('.callout-title, .admonition-title, [data-callout-type]');
			const label = titleEl ? cleanText(titleEl) : 'Note';
			let cText = cleanText(node);
			if (titleEl && cText.startsWith(label)) {
				cText = cText.slice(label.length).trim();
			}
			if (cText) {
				targetArray.push({ type: 'callout', label, text: cText });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 6. Dividers
		if (tag === 'hr') {
			targetArray.push({ type: 'divider' });
			markSubtreeConsumed(node);
			return;
		}

		// 7. Native Dropdowns (<select>)
		if (tag === 'select') {
			const items = [];
			for (const child of node.children) {
				if (child.tagName === 'OPTGROUP') {
					const groupLabel = child.label || child.getAttribute('label') || 'Group';
					items.push({ text: `[${groupLabel}]`, depth: 0 });
					for (const opt of child.querySelectorAll('option')) {
						if (!opt.disabled && opt.text?.trim()) {
							items.push({ text: opt.text.trim(), depth: 1 });
						}
					}
				} else if (child.tagName === 'OPTION') {
					if (!child.disabled && child.text?.trim()) {
						items.push({ text: child.text.trim(), depth: 0 });
					}
				}
			}
			if (items.length) {
				targetArray.push({ type: 'bulletList', items });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 8. Custom Dropdowns ([role="listbox"])
		if (node.getAttribute?.('role') === 'listbox') {
			const items = [...node.querySelectorAll('[role="option"]')]
				.filter(shown)
				.map((opt) => ({ text: cleanText(opt), depth: 0 }))
				.filter((i) => i.text);
			if (items.length) {
				targetArray.push({ type: 'bulletList', items });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 9. Lists (ul, ol)
		if (tag === 'ul' || tag === 'ol') {
			const listItems = extractListItems(node, 0);
			if (listItems.length) {
				targetArray.push({
					type: tag === 'ol' ? 'numberedList' : 'bulletList',
					items: listItems
				});
			}
			markSubtreeConsumed(node);
			return;
		}

		// 10. Native Disclosures (<details>)
		if (tag === 'details') {
			const summaryEl = node.querySelector('summary');
			const summaryText = summaryEl ? cleanText(summaryEl) : 'Details';
			if (summaryEl) consumed.add(summaryEl);

			const children = [];
			for (const child of node.children) {
				if (child !== summaryEl) {
					traverse(child, children);
				}
			}
			targetArray.push({ type: 'toggle', text: summaryText, children });
			markSubtreeConsumed(node);
			return;
		}

		// 11. Images & Captions
		if (tag === 'img') {
			const label = (node.alt || node.title || '').trim();
			const rawSrc = node.getAttribute('src') || node.currentSrc || node.src || '';
			const src = rawSrc ? safeUrl(rawSrc, node) : '';
			if (src || label) {
				targetArray.push({ type: 'image', text: label, src });
			}
			markSubtreeConsumed(node);
			return;
		}
		if (tag === 'figcaption') {
			const capText = cleanText(node);
			if (capText) {
				targetArray.push({ type: 'caption', text: capText });
			}
			markSubtreeConsumed(node);
			return;
		}

		// 12. Paragraphs (<p>)
		if (tag === 'p') {
			const inlines = parseInlineNodes(node.childNodes);
			const pText = inlines.map((i) => i.text).join('').trim() || cleanText(node);
			if (pText) {
				const anchor = node.closest('a[href]') || node.querySelector('a[href]');
				targetArray.push({
					type: 'paragraph',
					text: pText,
					href: anchor ? safeUrl(anchor.getAttribute('href') || anchor.href, anchor) : '',
					inlines: inlines.length ? inlines : undefined
				});
			}
			markSubtreeConsumed(node);
			return;
		}

		// 13. Accessible Same-Origin Frames (and fallback link for cross-origin embeds)
		if (tag === 'iframe' || tag === 'frame') {
			let traversed = false;
			try {
				const doc = node.contentDocument;
				if (doc && doc.body) {
					traverse(doc.body, targetArray);
					traversed = true;
				}
			} catch {}
			if (!traversed) {
				const rawSrc = node.getAttribute('src') || node.src || '';
				const frameSrc = rawSrc ? safeUrl(rawSrc, node) : '';
				const wAttr = node.getAttribute('width');
				const hAttr = node.getAttribute('height');
				const isTiny = (wAttr !== null && Number(wAttr) === 0) || (hAttr !== null && Number(hAttr) === 0);
				if (frameSrc && !isTiny) {
					crossOriginFramesSkipped++;
					targetArray.push({
						type: 'paragraph',
						text: node.title?.trim() || 'Embedded content',
						href: frameSrc
					});
				}
			}
			markSubtreeConsumed(node);
			return;
		}

		// 14. Containers: distinguish leaf text containers from composite wrappers
		if (hasBlockChildren(node)) {
			let currentInlineNodes = [];
			for (const child of node.childNodes) {
				if (child.nodeType === 3) {
					const val = child.textContent.replace(/\u00a0/g, ' ').trim();
					if (val) currentInlineNodes.push(child);
				} else if (child.nodeType === 1) {
					if (!isInlineElement(child)) {
						if (currentInlineNodes.length) {
							const inlines = parseInlineNodes(currentInlineNodes);
							const inlineText = inlines.map((i) => i.text).join('').trim();
							if (inlineText) {
								targetArray.push({ type: 'paragraph', text: inlineText, inlines });
							}
							for (const n of currentInlineNodes) consumed.add(n);
							currentInlineNodes = [];
						}
						traverse(child, targetArray);
					} else {
						currentInlineNodes.push(child);
					}
				}
			}
			if (currentInlineNodes.length) {
				const inlines = parseInlineNodes(currentInlineNodes);
				const inlineText = inlines.map((i) => i.text).join('').trim();
				if (inlineText) {
					targetArray.push({ type: 'paragraph', text: inlineText, inlines });
				}
				for (const n of currentInlineNodes) consumed.add(n);
			}
			return;
		}

		// Leaf text container without block children
		const inlines = parseInlineNodes(node.childNodes);
		const directText = inlines.map((i) => i.text).join('').trim() || cleanText(node);
		if (directText) {
			const anchor = node.closest('a[href]') || node.querySelector('a[href]');
			targetArray.push({
				type: 'paragraph',
				text: directText,
				href: anchor ? safeUrl(anchor.getAttribute('href') || anchor.href, anchor) : '',
				inlines: inlines.length ? inlines : undefined
			});
		}
		markSubtreeConsumed(node);
	}

	let linksModeResult = null;

	try {
		if (mode === 'links') {
			const links = [];
			const keys = new Set();
			for (const a of root.querySelectorAll('a[href]')) {
				if (!shown(a) || a.closest(ignoredSelector)) continue;
				const href = safeUrl(a.getAttribute('href') || a.href, a);
				const label = cleanText(a) || a.getAttribute('aria-label') || a.title || 'Link';
				const key = `${label}|${href}`;
				if (href && !keys.has(key)) {
					keys.add(key);
					links.push({ text: label, href, title: a.title || '' });
				}
			}
			const docTitle = document.title ? document.title.trim() : '';
			linksModeResult = links.length
				? {
						ok: true,
						title: docTitle,
						url: location.href,
						blocks: [{ type: 'links', items: links }],
						warnings: [],
						message: ''
					}
				: {
						ok: false,
						title: '',
						blocks: [],
						warnings: [],
						message: 'No useful links were found.'
					};
		} else {
			traverse(root, blocks);

			// Virtualized scroller sweep: if page has more scrollable content and is virtualized
			if (
				isVirtualized &&
				scroller &&
				typeof scroller.scrollHeight === 'number' &&
				typeof scroller.clientHeight === 'number'
			) {
				const clientH = scroller.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800);
				if (scroller.scrollHeight > clientH * 1.3) {
					const maxSweepTime = Date.now() + 6000;
					let currentTop = scroller.scrollTop || 0;
					if (currentTop > 0) {
						currentTop = 0;
						await setScrollerPos(0);
						traverse(root, blocks);
					}
					const step = Math.max(400, Math.floor(clientH * 0.8));
					let prevScrollTop = -1;

					while (Date.now() < maxSweepTime) {
						currentTop += step;
						await setScrollerPos(currentTop);
						traverse(root, blocks);
						if (
							scroller.scrollTop === prevScrollTop ||
							scroller.scrollTop + clientH >= scroller.scrollHeight - 15
						) {
							break;
						}
						prevScrollTop = scroller.scrollTop;
					}
				}
			}
		}
	} finally {
		// Restore all expanded disclosures and scroll positions in strict reverse order
		while (cleanupTasks.length > 0) {
			const task = cleanupTasks.pop();
			try {
				await task();
			} catch {
				failedRestorations++;
			}
		}
	}

	// Completeness & Limitation Warnings
	const hasLazyContent =
		root.scrollHeight > root.clientHeight * 2.8 ||
		Boolean(root.querySelector('[data-virtualized], [class*="virtualized" i], [class*="infinite-scroll" i]'));

	if (hasLazyContent) {
		warnings.push('Long or virtualized content outside the rendered page may be incomplete.');
	}
	if (crossOriginFramesSkipped > 0) {
		warnings.push('Some cross-origin embedded frames could not be read directly; links were included where available.');
	}

	if (!deepCapture) {
		const hasCollapsed = Boolean(
			root.querySelector('details:not([open]), [aria-expanded="false"], [data-state="closed"]')
		);
		if (hasCollapsed) {
			warnings.push('Collapsed sections were skipped. Enable Deep Capture to include them.');
		}
	} else {
		if (unsupportedExpanders > 0) {
			warnings.push(`${unsupportedExpanders} custom collapsed section(s) could not be safely opened.`);
		}
		if (failedExpansions > 0) {
			warnings.push(`${failedExpansions} section(s) failed to open.`);
		}
		if (failedRestorations > 0) {
			warnings.push(`Could not restore original collapsed state for ${failedRestorations} section(s).`);
		}
		if (hitSafetyLimit) {
			warnings.push(
				`Deep Capture reached the safety limit (${maxExpanders} sections / ${maxWaitMs}ms). Some collapsed sections remain unprocessed.`
			);
		}
	}

	// If mode was links, return the links result with updated completeness metadata
	if (mode === 'links' && linksModeResult) {
		return {
			...linksModeResult,
			warnings: [...linksModeResult.warnings, ...warnings],
			metadata: {
				blockCount: linksModeResult.blocks.length,
				codeBlockCount: 0,
				sectionsOpened,
				sectionsProcessed,
				unsupportedExpanders,
				failedExpansions,
				failedRestorations,
				hasLazyContent,
				hitSafetyLimit,
				durationMs: Date.now() - startTime
			}
		};
	}

	// Count code blocks including nested toggles
	function countCodeBlocks(items) {
		let count = 0;
		for (const b of items) {
			if (b.type === 'code') count++;
			if (b.type === 'toggle' && Array.isArray(b.children)) {
				count += countCodeBlocks(b.children);
			}
		}
		return count;
	}

	const title =
		cleanText(root.querySelector('h1')) ||
		cleanText(
			document.querySelector(
				'.notion-header-block, [class*="notion-header-block"], [class*="notion-h1-block"], h1'
			)
		) ||
		(document.title ? document.title.replace(/\s*[-|]\s*Notion\s*$/i, '').trim() : '');

	if (!blocks.length) {
		return {
			ok: false,
			title,
			blocks: [],
			warnings,
			message: 'No readable content found in the selected region.',
			metadata: {
				blockCount: 0,
				codeBlockCount: 0,
				sectionsOpened,
				sectionsProcessed,
				unsupportedExpanders,
				failedExpansions,
				failedRestorations,
				hasLazyContent,
				hitSafetyLimit,
				durationMs: Date.now() - startTime
			}
		};
	}

	return {
		ok: true,
		title,
		url: location.href,
		blocks,
		warnings,
		message: '',
		metadata: {
			blockCount: blocks.length,
			codeBlockCount: countCodeBlocks(blocks),
			sectionsOpened,
			sectionsProcessed,
			unsupportedExpanders,
			failedExpansions,
			failedRestorations,
			hasLazyContent,
			hitSafetyLimit,
			durationMs: Date.now() - startTime
		}
	};
}
