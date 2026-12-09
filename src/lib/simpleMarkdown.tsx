import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { api, toAssetUrl } from "./api";

function resolveImageSrc(rawSrc: string, baseDir: string): string {
  const trimmed = rawSrc.trim();
  if (
    /^(https?:|data:|blob:|asset:)/i.test(trimmed)
  ) {
    return trimmed;
  }
  if (/^[a-zA-Z]:[\\/]/.test(trimmed)) {
    return toAssetUrl(trimmed.replace(/\//g, "\\"));
  }
  const cleanRel = trimmed.replace(/^\.[\\/]/, "").replace(/\//g, "\\");
  const joined = `${baseDir.replace(/\\+$/, "")}\\${cleanRel}`;
  return toAssetUrl(joined);
}

function isSafeExternalUrl(url: string): boolean {
  return /^(https?:|mailto:)/i.test(url.trim());
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="my-3 rounded-xl border overflow-hidden"
      style={{
        borderColor: "var(--fm-border)",
        background: "var(--fm-code-bg)",
      }}
    >
      <div
        className="px-3 py-1.5 border-b flex items-center justify-between text-[11px]"
        style={{
          borderColor: "var(--fm-border)",
          color: "var(--fm-text-subtle)",
        }}
      >
        <span className="font-mono uppercase">{lang || "code"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="px-2 py-0.5 rounded fm-hover flex items-center gap-1 transition"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-500" />
              <span>已复制</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto fm-scroll font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(
  text: string,
  baseDir: string,
  keyPrefix: string
): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text;
  let idx = 0;

  // Match inline code, images, links, bold, strikethrough, italic
  const tokenRe =
    /(`[^`]+`|!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*)/;

  while (rest.length > 0) {
    const m = tokenRe.exec(rest);
    if (!m || m.index === undefined) {
      nodes.push(rest);
      break;
    }
    if (m.index > 0) {
      nodes.push(rest.slice(0, m.index));
    }
    const token = m[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded font-mono text-[0.88em]"
          style={{
            background: "var(--fm-code-bg)",
            border: "1px solid var(--fm-border)",
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("![")) {
      const inner = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(token);
      if (inner) {
        nodes.push(
          <img
            key={key}
            src={resolveImageSrc(inner[2], baseDir)}
            alt={inner[1]}
            className="inline-block max-w-full rounded-lg border my-2"
            style={{ borderColor: "var(--fm-border)" }}
          />
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("[")) {
      const inner = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (inner) {
        const href = inner[2].trim();
        if (isSafeExternalUrl(href)) {
          nodes.push(
            <button
              key={key}
              type="button"
              onClick={() => {
                api.openWithDefault(href).catch(() => {});
              }}
              className="underline decoration-dotted hover:opacity-80 cursor-pointer"
              style={{ color: "var(--fm-accent)" }}
              title={href}
            >
              {renderInline(inner[1], baseDir, `${key}-lnk`)}
            </button>
          );
        } else {
          nodes.push(
            <span
              key={key}
              className="underline decoration-dotted"
              style={{ color: "var(--fm-accent)" }}
              title={href}
            >
              {renderInline(inner[1], baseDir, `${key}-txt`)}
            </span>
          );
        }
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(
        <strong key={key} className="font-semibold">
          {renderInline(token.slice(2, -2), baseDir, `${key}-b`)}
        </strong>
      );
    } else if (token.startsWith("~~")) {
      nodes.push(
        <del key={key} className="opacity-70">
          {renderInline(token.slice(2, -2), baseDir, `${key}-d`)}
        </del>
      );
    } else if (token.startsWith("*")) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), baseDir, `${key}-i`)}
        </em>
      );
    } else {
      nodes.push(token);
    }

    rest = rest.slice(m.index + token.length);
  }

  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("-")) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed) ||
    /^\|?\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

export function SimpleMarkdown({
  content,
  baseDir,
}: {
  content: string;
  baseDir: string;
}) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = `md-${blockKey++}`;

    if (line.trim() === "") {
      i++;
      continue;
    }

    // Fenced code block
    const fence = /^```(.*)$/.exec(line.trim());
    if (fence) {
      const lang = fence[1].trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(<CodeBlock key={key} lang={lang} code={codeLines.join("\n")} />);
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push(
        <hr
          key={key}
          className="my-4 border-t"
          style={{ borderColor: "var(--fm-border)" }}
        />
      );
      i++;
      continue;
    }

    // Heading
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2];
      const cls =
        level === 1
          ? "text-2xl font-bold mt-4 mb-2 pb-1.5 border-b"
          : level === 2
          ? "text-xl font-bold mt-4 mb-2 pb-1 border-b"
          : level === 3
          ? "text-base font-semibold mt-3 mb-1.5"
          : "text-sm font-semibold mt-2.5 mb-1";
      blocks.push(
        <div
          key={key}
          className={cls}
          style={{ borderColor: "var(--fm-border)" }}
        >
          {renderInline(text, baseDir, key)}
        </div>
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].trimStart().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key}
          className="my-2.5 pl-3.5 py-1 border-l-3 text-sm space-y-1"
          style={{
            borderColor: "var(--fm-accent)",
            background: "var(--fm-accent-soft)",
            color: "var(--fm-text-muted)",
          }}
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi}>{renderInline(ql, baseDir, `${key}-q-${qi}`)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // GFM Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={key}
          className="my-3 overflow-x-auto rounded-xl border fm-scroll"
          style={{ borderColor: "var(--fm-border)" }}
        >
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr style={{ background: "var(--fm-code-bg)" }}>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3 py-2 text-left font-semibold border-b"
                    style={{ borderColor: "var(--fm-border)" }}
                  >
                    {renderInline(h, baseDir, `${key}-th-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-t"
                  style={{ borderColor: "var(--fm-border)" }}
                >
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3 py-1.5">
                      {renderInline(row[ci] || "", baseDir, `${key}-td-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered or task list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key} className="my-2 pl-5 space-y-1 list-disc">
          {items.map((item, idx) => {
            const task = /^\[( |x|X)\]\s+(.*)$/.exec(item);
            if (task) {
              const checked = task[1].toLowerCase() === "x";
              return (
                <li key={idx} className="list-none -ml-4 flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    readOnly
                    className="mt-1 accent-[var(--fm-accent)]"
                  />
                  <span>{renderInline(task[2], baseDir, `${key}-li-${idx}`)}</span>
                </li>
              );
            }
            return (
              <li key={idx}>{renderInline(item, baseDir, `${key}-li-${idx}`)}</li>
            );
          })}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={key} className="my-2 pl-5 space-y-1 list-decimal">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, baseDir, `${key}-ol-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (stop before another block construct)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^```/.test(lines[i].trim()) &&
      !/^(#{1,6})\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
      !(
        lines[i].includes("|") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={key} className="my-2 leading-relaxed">
        {renderInline(paraLines.join(" "), baseDir, key)}
      </p>
    );
  }

  return (
    <div className="text-sm select-text" style={{ color: "var(--fm-text)" }}>
      {blocks.length > 0 ? (
        blocks
      ) : (
        <div className="text-xs italic" style={{ color: "var(--fm-text-subtle)" }}>
          （空文档）
        </div>
      )}
    </div>
  );
}
