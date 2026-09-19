import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Lightweight markdown renderer for trusted, internally-authored content. */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${i++}`;
    if (tok.startsWith("**")) out.push(<strong key={key} className="font-semibold text-fg">{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("`")) out.push(<code key={key} className="rounded-md bg-surface-3 px-1.5 py-0.5 font-mono text-[0.85em] text-accent">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("[")) {
      const mm = /\[([^\]]+)\]\(([^)]+)\)/.exec(tok)!;
      out.push(<a key={key} href={mm[2]} className="font-medium text-accent underline-offset-4 hover:underline">{mm[1]}</a>);
    } else out.push(<em key={key}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export function Markdown({ content, className }: { content: string; className?: string }) {
  const lines = content.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith("```")) code.push(lines[i++]!);
      i++;
      blocks.push(
        <pre key={key++} className="my-4 overflow-x-auto rounded-xl border border-border bg-surface-2 p-4 text-[13px] leading-6 text-fg">
          <code>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const text = heading[2]!;
      const id = slugify(text);
      const cls = level <= 2 ? "mt-8 mb-3 text-xl font-semibold text-fg first:mt-0" : "mt-6 mb-2 text-base font-semibold text-fg";
      blocks.push(level <= 2 ? <h2 key={key++} id={id} className={cls}>{inline(text, `h${key}`)}</h2> : <h3 key={key++} id={id} className={cls}>{inline(text, `h${key}`)}</h3>);
      i++;
      continue;
    }
    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith("|")) {
        const cells = lines[i]!.split("|").slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={key++} className="my-4 overflow-x-auto rounded-xl border border-border">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead className="bg-surface-2 text-xs uppercase tracking-wide text-subtle">
              <tr>{head?.map((c, ci) => <th key={ci} className="px-3.5 py-2.5 font-semibold">{inline(c, `th${ci}`)}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {body.map((r, ri) => (
                <tr key={ri} className="hover:bg-surface-2/60">{r.map((c, ci) => <td key={ci} className={cn("px-3.5 py-2.5 text-muted", ci === 0 && "font-medium text-fg")}>{inline(c, `td${ri}${ci}`)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: string[] = [];
      const test = ordered ? /^\s*\d+\.\s+/ : /^\s*[-*]\s+/;
      while (i < lines.length && test.test(lines[i]!)) items.push(lines[i++]!.replace(test, ""));
      const cls = "my-3 space-y-1.5 pl-5 text-[15px] leading-7 text-muted marker:text-accent";
      blocks.push(ordered ? <ol key={key++} className={cn(cls, "list-decimal")}>{items.map((it, ii) => <li key={ii}>{inline(it, `li${key}${ii}`)}</li>)}</ol> : <ul key={key++} className={cn(cls, "list-disc")}>{items.map((it, ii) => <li key={ii}>{inline(it, `li${key}${ii}`)}</li>)}</ul>);
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">")) quote.push(lines[i++]!.replace(/^>\s?/, ""));
      blocks.push(
        <blockquote key={key++} className="my-4 rounded-r-xl border-l-[3px] border-accent bg-accent/8 px-4 py-3 text-[15px] leading-7 text-fg">
          {inline(quote.join(" "), `q${key}`)}
        </blockquote>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,4}\s|```|\||>|\s*[-*]\s|\s*\d+\.\s)/.test(lines[i]!)) para.push(lines[i++]!);
    blocks.push(
      <p key={key++} className="my-3 text-[15px] leading-7 text-muted">
        {para.map((p, pi) => (
          <Fragment key={pi}>
            {inline(p, `p${key}${pi}`)}
            {pi < para.length - 1 && <br />}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className={cn("max-w-none", className)}>{blocks}</div>;
}
