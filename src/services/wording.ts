import { parseDocument } from 'htmlparser2';
import { createHash } from 'node:crypto';

export type Wording = { text: string; structure: string };
export const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
type Node = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: Node[];
  marks?: { type: string }[];
  [key: string]: unknown;
};
function sorted(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sorted);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, sorted(x)]),
    );
  return v;
}
// Keep block boundaries, code, links, and non-presentational metadata significant.
export function wording(summary: string, doc: unknown): Wording {
  const lines: string[] = [];
  function walk(n: Node, literal = false): unknown {
    const { type, attrs, content, marks, text, ...rest } = n;
    const strict =
      literal ||
      ['codeBlock', 'code', 'pre', 'ac:plain-text-body'].includes(type) ||
      !!marks?.some((m) => m.type === 'code');
    const meta = { ...attrs };
    if (type === 'heading') delete meta.level;
    const styles = (marks ?? []).filter((m) => strict || !['strong', 'em'].includes(m.type));
    const value = text === undefined ? '' : strict ? text : text.replace(/[ \t]+/g, ' ');
    if (text !== undefined) lines.push(text);
    if (type === 'hardBreak' || type === 'br') lines.push('\n');
    const children = (content ?? []).map((x) => walk(x, strict));
    if (!['text', 'inlineCard', 'hardBreak'].includes(type)) lines.push('\n');
    return [type, meta, styles, rest, value, children];
  }
  const tree = walk(
    typeof doc === 'string'
      ? { type: 'paragraph', content: [{ type: 'text', text: doc }] }
      : ((doc ?? { type: 'doc' }) as Node),
  );
  const text = summary + '\n' + lines.join('');
  // Strip trailing horizontal whitespace only at the end of a prose block.
  function trim(v: any): any {
    const [type, meta, styles, rest, value, children] = v;
    if (['codeBlock', 'code', 'pre', 'ac:plain-text-body'].includes(type)) return v;
    const next = children.map(trim);
    const last = next.at(-1);
    if (last?.[0] === 'text' && !last[2].length) last[4] = last[4].replace(/[ \t]+$/, '');
    return [type, meta, styles, rest, value, next];
  }
  return {
    text,
    structure: digest([summary.replace(/[ \t]+/g, ' ').replace(/[ \t]+$/, ''), sorted(trim(tree))]),
  };
}

export function storageWording(html: string): Wording {
  const root = parseDocument(html, { xmlMode: true, decodeEntities: true });
  function nodes(items: typeof root.children, strict = false): Node[] {
    return items.flatMap((n): Node[] => {
      if (n.type === 'text') return [{ type: 'text', text: n.data }];
      if (!('attribs' in n)) return [{ type: n.type, raw: 'data' in n ? n.data : '' }];
      const content = nodes(n.children, strict || ['code', 'pre', 'ac:plain-text-body'].includes(n.name));
      if (!strict && ['strong', 'em'].includes(n.name) && !Object.keys(n.attribs).length) return content;
      return [{ type: /^h[1-6]$/.test(n.name) ? 'heading' : n.name, attrs: n.attribs, content }];
    });
  }
  return wording('', { type: 'doc', content: nodes(root.children) });
}

export function classify(before: Wording, after: Wording) {
  if (before.structure === after.structure) return 'formatting';
  const critical = (text: string) =>
    text.match(
      /[-+]?\d+(?:[.,]\d+)*\s*[\p{L}µ%°/]*|[<>=≤≥≠±]|\b(?:not|no|never|except|unless|without|mustn't|mg|kg|ml|g|mm|cm|hz)\b/giu,
    ) ?? [];
  return JSON.stringify(critical(before.text)) !== JSON.stringify(critical(after.text))
    ? 'material'
    : 'review';
}

export function boundedResult<T extends { wording?: Record<string, Wording>; snapshotTruncated?: boolean }>(
  data: T,
): T {
  const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v), 'utf8');
  const result = { ...data };
  if ((result.wording && bytes(result.wording) > 65536) || bytes(result) > 196608) {
    delete result.wording;
    result.snapshotTruncated = true;
  }
  if (bytes(result) > 196608)
    throw new Error('Evidence record too large. Reduce linked requirements and retry.');
  return result;
}
