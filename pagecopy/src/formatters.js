const clean = (value) => String(value ?? "").replace(/\r\n?/g, "\n").trim();
const lines = (value) => clean(value).split("\n");

const linkText = (item, markdown) => {
	const text = clean(item.text);
	const href = clean(item.href);
	if (!href) return text;
	return markdown
		? `[${text.replace(/[\[\]]/g, "\\$&")}](${href.replace(/[()]/g, "\\$&")})`
		: `${text}${text ? " — " : ""}${href}`;
};

export const codeFence = (text) => {
	const raw = String(text ?? "").replace(/\r\n?/g, "\n");
	const matches = [...raw.matchAll(/`+/g)].map((m) => m[0].length);
	const maxTicks = matches.length ? Math.max(...matches) : 0;
	return "`".repeat(Math.max(3, maxTicks + 1));
};

export function formatInlines(inlines, markdown) {
	if (!Array.isArray(inlines) || !inlines.length) return "";
	return inlines
		.map((item) => {
			const text = String(item.text ?? "");
			if (!text) return "";
			if (item.type === "code") {
				if (!markdown) return text;
				const ticks = text.includes("`") ? "``" : "`";
				const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
				return `${ticks}${pad}${text}${pad}${ticks}`;
			}
			if (item.type === "link") {
				const href = clean(item.href);
				if (!href) return text;
				if (!markdown) return `${text}${text && text !== href ? " — " : ""}${href}`;
				return `[${text.replace(/[\[\]]/g, "\\$&")}](${href.replace(/[()]/g, "\\$&")})`;
			}
			return text;
		})
		.join("");
}

function formatList(block, markdown) {
	const items = Array.isArray(block.items) ? block.items : [];
	return items
		.map((item, index) => {
			const depth = Math.max(0, Number(item.depth) || 0);
			const marker = block.ordered ? `${Number(item.number) || index + 1}.` : "-";
			const content =
				Array.isArray(item.inlines) && item.inlines.length > 0
					? formatInlines(item.inlines, markdown)
					: linkText(item, markdown);
			return `${"  ".repeat(depth)}${marker} ${content}`;
		})
		.join("\n");
}

function formatTable(block, markdown) {
	const rows = Array.isArray(block.rows) ? block.rows : [];
	if (!rows.length) return "";
	const normal = rows.map((row) => (Array.isArray(row) ? row : []).map((cell) => clean(cell)));
	if (!markdown) return normal.map((row) => row.join("\t")).join("\n");
	const width = Math.max(...normal.map((row) => row.length));
	const escaped = normal.map((row) =>
		Array.from({ length: width }, (_, i) => (row[i] ?? "").replace(/\|/g, "\\|").replace(/\n/g, "<br>"))
	);
	return [
		`| ${escaped[0].join(" | ")} |`,
		`| ${Array(width).fill("---").join(" | ")} |`,
		...escaped.slice(1).map((row) => `| ${row.join(" | ")} |`)
	].join("\n");
}

function formatBlock(block, markdown) {
	const text = clean(block?.text);
	switch (block?.type) {
		case "heading":
			return `${"#".repeat(Math.min(6, Math.max(1, Number(block.level) || 1)))} ${text}`;
		case "paragraph":
		case "caption": {
			if (Array.isArray(block?.inlines) && block.inlines.length > 0) {
				return formatInlines(block.inlines, markdown);
			}
			return block?.href ? linkText({ text, href: block.href }, markdown) : text;
		}
		case "image": {
			const src = clean(block.src);
			if (!src) return text;
			return markdown
				? `![${text.replace(/[\[\]]/g, "\\$&")}](${src.replace(/[()]/g, "\\$&")})`
				: `${text}${text ? " — " : ""}${src}`;
		}
		case "links":
			return (block.items || []).map((item) => linkText(item, markdown)).filter(Boolean).join("\n");
		case "page":
			return `${markdown ? `## Page ${block.number}` : `[Page ${block.number}]`}\n\n${text}`;
		case "bulletList":
			return formatList(block, markdown);
		case "numberedList":
			return formatList({ ...block, ordered: true }, markdown);
		case "quote":
			return lines(text).map((line) => `> ${line}`).join("\n");
		case "callout":
			return markdown ? `> **${clean(block.label) || "Note"}:** ${text}` : `${clean(block.label) || "Note"}: ${text}`;
		case "code": {
			const fence = codeFence(block.text);
			const lang = clean(block.language);
			const codeText = String(block.text ?? "").replace(/\r\n?/g, "\n").replace(/^\n+|\n+$/g, "");
			return markdown ? `${fence}${lang ? lang : ""}\n${codeText}\n${fence}` : codeText;
		}
		case "table":
			return formatTable(block, markdown);
		case "toggle": {
			const childText = block.children?.length ? formatDocument({ blocks: block.children }, markdown) : "";
			if (!childText) return text;
			return text ? `${text}\n${childText}` : childText;
		}
		case "divider":
			return markdown ? "---" : "────────";
		case "unsupported":
			return text;
		default:
			return text;
	}
}

export function formatDocument(page, markdown = false) {
	const title = clean(page?.title);
	const url = clean(page?.url);
	const blocks = Array.isArray(page?.blocks) ? page.blocks : [];
	const parts = [];
	const firstBlockIsTitle = blocks[0]?.type === "heading" && clean(blocks[0]?.text) === title;
	if (title && !firstBlockIsTitle) {
		parts.push(markdown ? `# ${title}` : title);
	}
	if (url && !firstBlockIsTitle) {
		parts.push(`Source: ${url}`);
	}
	blocks.forEach((block, index) => {
		const output = formatBlock(block, markdown);
		if (output) parts.push(output);
		if (index === 0 && firstBlockIsTitle && url) {
			parts.push(`Source: ${url}`);
		}
	});
	return parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

export const toPlainText = (page) => formatDocument(page, false);
export const toMarkdown = (page) => formatDocument(page, true);
