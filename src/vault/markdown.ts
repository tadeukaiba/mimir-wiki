import matter from 'gray-matter';

export type ParsedNote = { data: Record<string, unknown>; body: string; malformed?: boolean };

const refuse = (): never => {
  throw new Error('Only YAML frontmatter is supported');
};

export function normalizeEol(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Parses frontmatter + body. Never throws: malformed YAML yields `{ data: {}, malformed: true }`. */
export function parseNote(text: string): ParsedNote {
  const src = normalizeEol(text);
  try {
    // Only YAML. gray-matter would otherwise eval `---js` / `---javascript` frontmatter, and
    // passing an options object also disables its shared cache.
    if (/^---[ \t]*[^\s-]/.test(src)) return { data: {}, body: src, malformed: true };
    const parsed = matter(src, { language: 'yaml', engines: { js: refuse, javascript: refuse } });
    const data =
      parsed.data && typeof parsed.data === 'object'
        ? (parsed.data as Record<string, unknown>)
        : {};
    return { data, body: parsed.content };
  } catch {
    return { data: {}, body: src, malformed: true };
  }
}

const isHeading = (line: string) => /^#{1,2} /.test(line);

/** Lines of the section that starts at `heading` (exact line) up to the next `#`/`##` heading. */
export function sectionLines(body: string, heading: string): string[] {
  const lines = normalizeEol(body).split('\n');
  const start = lines.findIndex((l) => l.trimEnd() === heading);
  if (start === -1) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length && !isHeading(lines[i]); i++) out.push(lines[i]);
  return out;
}
