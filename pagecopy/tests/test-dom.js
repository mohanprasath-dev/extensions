export class MockHTMLCollection {
	constructor(elements) {
		for (let i = 0; i < elements.length; i++) {
			this[i] = elements[i];
		}
		this.length = elements.length;
	}

	item(index) {
		return this[index] || null;
	}

	indexOf(element) {
		for (let i = 0; i < this.length; i++) {
			if (this[i] === element) return i;
		}
		return -1;
	}

	*[Symbol.iterator]() {
		for (let i = 0; i < this.length; i++) {
			yield this[i];
		}
	}
}

export class MockNode {
	constructor(nodeType) {
		this.nodeType = nodeType;
		this.parentElement = null;
		this.childNodes = [];
	}

	appendChild(child) {
		if (child.parentElement) {
			child.parentElement.removeChild(child);
		}
		child.parentElement = this;
		this.childNodes.push(child);
		return child;
	}

	removeChild(child) {
		const index = this.childNodes.indexOf(child);
		if (index !== -1) {
			this.childNodes.splice(index, 1);
			child.parentElement = null;
		}
		return child;
	}

	get children() {
		return new MockHTMLCollection(this.childNodes.filter((n) => n.nodeType === 1));
	}

	get firstElementChild() {
		return this.children[0] || null;
	}

	get nextElementSibling() {
		if (!this.parentElement) return null;
		const siblings = this.parentElement.children;
		const idx = siblings.indexOf(this);
		return idx !== -1 && idx + 1 < siblings.length ? siblings[idx + 1] : null;
	}

	contains(other) {
		let curr = other;
		while (curr) {
			if (curr === this) return true;
			curr = curr.parentElement;
		}
		return false;
	}
}

export class MockText extends MockNode {
	constructor(text = '') {
		super(3);
		this.textContent = String(text);
	}

	get innerText() {
		return this.textContent;
	}
}

export class MockElement extends MockNode {
	constructor(tagName) {
		super(1);
		this.tagName = tagName.toUpperCase();
		this.attributes = new Map();
		this.listeners = new Map();
		this.style = { display: 'block', visibility: 'visible' };
		this._open = false;
		this.scrollHeight = 100;
		this.clientHeight = 100;
		this.scrollTop = 0;
		this.scrollLeft = 0;
		this.shadowRoot = null;
		this.contentDocument = null;
	}

	get id() {
		return this.getAttribute('id') || '';
	}
	set id(val) {
		this.setAttribute('id', val);
	}

	get className() {
		return this.getAttribute('class') || '';
	}
	set className(val) {
		this.setAttribute('class', val);
	}

	get classList() {
		return {
			contains: (cls) => this.className.split(/\s+/).filter(Boolean).includes(cls),
			add: (cls) => {
				const classes = new Set(this.className.split(/\s+/).filter(Boolean));
				classes.add(cls);
				this.className = [...classes].join(' ');
			},
			remove: (cls) => {
				const classes = this.className.split(/\s+/).filter(Boolean).filter((c) => c !== cls);
				this.className = classes.join(' ');
			},
			toggle: (cls, force) => {
				const has = this.classList.contains(cls);
				const add = force !== undefined ? force : !has;
				if (add) this.classList.add(cls);
				else this.classList.remove(cls);
				return add;
			}
		};
	}

	get dataset() {
		const data = {};
		for (const [key, val] of this.attributes) {
			if (key.startsWith('data-')) {
				const prop = key.slice(5).replace(/-([a-z])/g, (_, l) => l.toUpperCase());
				data[prop] = val;
			}
		}
		return data;
	}

	get hidden() {
		return this.hasAttribute('hidden');
	}
	set hidden(val) {
		if (val) this.setAttribute('hidden', '');
		else this.removeAttribute('hidden');
	}

	get open() {
		return this._open;
	}
	set open(val) {
		const next = Boolean(val);
		if (this._open === next) return;
		this._open = next;
		if (this._open) {
			this.attributes.set('open', '');
			// WHATWG standard grouped details behavior:
			// If name attribute is present and non-empty, close sibling details with the same name in document tree
			const name = this.getAttribute('name');
			if (name && globalThis.document) {
				const allGrouped = globalThis.document.querySelectorAll(`details[name="${name}"]`);
				for (const other of allGrouped) {
					if (other !== this && other.open) {
						other.open = false;
					}
				}
			}
		} else {
			this.attributes.delete('open');
		}
	}

	get href() {
		return this.getAttribute('href') || '';
	}
	get alt() {
		return this.getAttribute('alt') || '';
	}
	get title() {
		return this.getAttribute('title') || '';
	}
	get label() {
		return this.getAttribute('label') || '';
	}
	get disabled() {
		return this.hasAttribute('disabled');
	}
	get text() {
		return this.textContent.trim();
	}

	getAttribute(name) {
		return this.attributes.has(name.toLowerCase()) ? this.attributes.get(name.toLowerCase()) : null;
	}

	setAttribute(name, val) {
		this.attributes.set(name.toLowerCase(), String(val));
		if (name.toLowerCase() === 'open') {
			this.open = true;
		}
	}

	removeAttribute(name) {
		this.attributes.delete(name.toLowerCase());
		if (name.toLowerCase() === 'open') {
			this.open = false;
		}
	}

	hasAttribute(name) {
		return this.attributes.has(name.toLowerCase());
	}

	get textContent() {
		return this.childNodes.map((c) => c.textContent).join('');
	}
	set textContent(val) {
		this.childNodes = [];
		this.appendChild(new MockText(val));
	}

	get innerText() {
		return this.textContent;
	}

	get rows() {
		if (this.tagName !== 'TABLE') return [];
		return this.querySelectorAll('tr');
	}

	get cells() {
		if (this.tagName !== 'TR') return [];
		return [...this.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
	}

	get options() {
		if (this.tagName !== 'SELECT') return [];
		return this.querySelectorAll('option');
	}

	cloneNode(deep = false) {
		const clone = new MockElement(this.tagName);
		for (const [k, v] of this.attributes) {
			clone.attributes.set(k, v);
		}
		clone._open = this._open;
		if (deep) {
			for (const child of this.childNodes) {
				if (child.nodeType === 1) {
					clone.appendChild(child.cloneNode(true));
				} else if (child.nodeType === 3) {
					clone.appendChild(new MockText(child.textContent));
				}
			}
		}
		return clone;
	}

	remove() {
		if (this.parentElement) {
			this.parentElement.removeChild(this);
		}
	}

	addEventListener(type, listener) {
		if (!this.listeners.has(type)) {
			this.listeners.set(type, []);
		}
		this.listeners.get(type).push(listener);
	}

	removeEventListener(type, listener) {
		if (this.listeners.has(type)) {
			const list = this.listeners.get(type).filter((l) => l !== listener);
			this.listeners.set(type, list);
		}
	}

	dispatchEvent(event) {
		const listeners = this.listeners.get(event.type) || [];
		for (const l of listeners) {
			l.call(this, event);
		}
		if (event.bubbles && this.parentElement) {
			this.parentElement.dispatchEvent(event);
		}
		return true;
	}

	click() {
		const ev = { type: 'click', bubbles: true, target: this, currentTarget: this };
		this.dispatchEvent(ev);
	}

	matches(sel) {
		return matchSelector(this, sel);
	}

	closest(sel) {
		let curr = this;
		while (curr && curr.nodeType === 1) {
			if (curr.matches(sel)) return curr;
			curr = curr.parentElement;
		}
		return null;
	}

	querySelector(sel) {
		return queryAll(this, sel)[0] || null;
	}

	querySelectorAll(sel) {
		return queryAll(this, sel);
	}
}

// Selector matching helper supporting tags, classes, IDs, attribute selectors, comma separation, and :not
function matchSingle(el, s) {
	s = s.trim();
	if (!s || s === '*') return true;

	// Handle :not(...)
	const notMatch = s.match(/^:not\((.+)\)$/);
	if (notMatch) {
		return !matchSingle(el, notMatch[1]);
	}

	// Tag name
	const tagMatch = s.match(/^[a-zA-Z0-9_-]+/);
	if (tagMatch) {
		if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
		s = s.slice(tagMatch[0].length);
	}

	// Classes
	const classMatches = s.match(/\.[a-zA-Z0-9_-]+/g);
	if (classMatches) {
		for (const c of classMatches) {
			if (!el.classList.contains(c.slice(1))) return false;
		}
		s = s.replace(/\.[a-zA-Z0-9_-]+/g, '');
	}

	// ID
	const idMatch = s.match(/#[a-zA-Z0-9_-]+/);
	if (idMatch) {
		if (el.id !== idMatch[0].slice(1)) return false;
		s = s.replace(/#[a-zA-Z0-9_-]+/, '');
	}

	// Attributes [attr] or [attr="val"] or [attr*="val"]
	const attrMatches = s.match(/\[([a-zA-Z0-9_-]+)(?:([*^$]?=)["']?([^"'\]]*)["']?)?\]/g);
	if (attrMatches) {
		for (const a of attrMatches) {
			const m = a.match(/\[([a-zA-Z0-9_-]+)(?:([*^$]?=)["']?([^"'\]]*)["']?)?\]/);
			const attrName = m[1];
			const op = m[2];
			const expectedVal = m[3];
			if (!el.hasAttribute(attrName)) return false;
			const actualVal = el.getAttribute(attrName);
			if (op === '=') {
				if (actualVal !== expectedVal) return false;
			} else if (op === '*=') {
				if (!actualVal.includes(expectedVal)) return false;
			} else if (op === '^=') {
				if (!actualVal.startsWith(expectedVal)) return false;
			} else if (op === '$=') {
				if (!actualVal.endsWith(expectedVal)) return false;
			}
		}
	}
	return true;
}

function matchSelector(el, selector) {
	const parts = selector.split(',').map((p) => p.trim());
	return parts.some((part) => {
		if (part.includes(' ')) {
			const sub = part.split(/\s+/);
			let curr = el;
			for (let i = sub.length - 1; i >= 0; i--) {
				if (!curr || !matchSingle(curr, sub[i])) return false;
				if (i > 0) curr = curr.parentElement;
			}
			return true;
		}
		return matchSingle(el, part);
	});
}

function queryAll(root, selector) {
	const results = [];
	function walk(node) {
		for (const child of node.children) {
			if (matchSelector(child, selector)) {
				results.push(child);
			}
			walk(child);
		}
	}
	walk(root);
	return results;
}

export class MockDocument {
	constructor() {
		this.documentElement = new MockElement('html');
		this.body = new MockElement('body');
		this.documentElement.appendChild(this.body);
		this.title = '';
	}

	createElement(tagName) {
		return new MockElement(tagName);
	}

	createTextNode(text) {
		return new MockText(text);
	}

	getElementById(id) {
		return queryAll(this.documentElement, `#${id}`)[0] || null;
	}

	querySelector(selector) {
		if (matchSelector(this.documentElement, selector)) return this.documentElement;
		return queryAll(this.documentElement, selector)[0] || null;
	}

	querySelectorAll(selector) {
		const list = queryAll(this.documentElement, selector);
		if (matchSelector(this.documentElement, selector)) list.unshift(this.documentElement);
		return list;
	}
}

export function parseHTML(html, parent) {
	const tokens = html.split(/(<\/?[a-zA-Z0-9_-]+(?:(?:\s+[^>]*)|(?:\s*))\/?>)/g).filter(Boolean);
	const stack = [parent];

	for (const token of tokens) {
		const current = stack[stack.length - 1];
		const openMatch = token.match(/^<([a-zA-Z0-9_-]+)(\s+[^>]*)?(\/?)>$/);
		const closeMatch = token.match(/^<\/([a-zA-Z0-9_-]+)>$/);

		if (openMatch) {
			const tagName = openMatch[1];
			const attrString = openMatch[2] || '';
			const selfClosing = openMatch[3] === '/' || ['img', 'hr', 'br', 'input'].includes(tagName.toLowerCase());

			const el = new MockElement(tagName);
			if (attrString) {
				const attrRegex = /([a-zA-Z0-9_-]+)(?:=["']([^"']*)["']|=([^\s>]+))?/g;
				let m;
				while ((m = attrRegex.exec(attrString)) !== null) {
					const name = m[1];
					const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : '';
					el.setAttribute(name, val);
				}
			}

			current.appendChild(el);
			if (!selfClosing) {
				stack.push(el);
			}
		} else if (closeMatch) {
			if (stack.length > 1 && stack[stack.length - 1].tagName.toLowerCase() === closeMatch[1].toLowerCase()) {
				stack.pop();
			}
		} else {
			if (token.length > 0) {
				current.appendChild(new MockText(token));
			}
		}
	}
}

export function createTestDOM(html = '', pageUrl = 'https://example.com/test') {
	const doc = new MockDocument();
	if (html) {
		parseHTML(html, doc.body);
	}

	const prevWindow = globalThis.window;
	const prevDocument = globalThis.document;
	const prevElement = globalThis.Element;
	const prevNode = globalThis.Node;
	const prevLocation = globalThis.location;
	const prevGetComputedStyle = globalThis.getComputedStyle;
	const prevMutationObserver = globalThis.MutationObserver;
	const prevEvent = globalThis.Event;

	let currentScrollX = 0;
	let currentScrollY = 0;

	globalThis.window = {
		location: new URL(pageUrl),
		get scrollX() {
			return currentScrollX;
		},
		get scrollY() {
			return currentScrollY;
		},
		get pageXOffset() {
			return currentScrollX;
		},
		get pageYOffset() {
			return currentScrollY;
		},
		scrollTo: (x, y) => {
			currentScrollX = x;
			currentScrollY = y;
		}
	};
	globalThis.document = doc;
	globalThis.Element = MockElement;
	globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3 };
	globalThis.location = new URL(pageUrl);
	globalThis.getComputedStyle = (el) => el.style || { display: 'block', visibility: 'visible' };
	globalThis.Event = class {
		constructor(type, opts = {}) {
			this.type = type;
			this.bubbles = Boolean(opts.bubbles);
		}
	};
	globalThis.MutationObserver = class {
		constructor(cb) {
			this.cb = cb;
		}
		observe() {}
		disconnect() {}
	};

	function teardown() {
		globalThis.window = prevWindow;
		globalThis.document = prevDocument;
		globalThis.Element = prevElement;
		globalThis.Node = prevNode;
		globalThis.location = prevLocation;
		globalThis.getComputedStyle = prevGetComputedStyle;
		globalThis.MutationObserver = prevMutationObserver;
		globalThis.Event = prevEvent;
	}

	return { document: doc, root: doc.body, teardown };
}
