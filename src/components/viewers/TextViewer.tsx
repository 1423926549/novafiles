import {
  AlertCircle,
  AlertTriangle,
  Braces,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  FileCode2,
  Loader2,
  Pencil,
  RefreshCw,
  Replace,
  Save,
  Search,
  SplitSquareHorizontal,
  Table2,
  WrapText,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api, formatBytes } from "../../lib/api";
import { parseCsvText } from "../../lib/csvParser";
import { SimpleMarkdown } from "../../lib/simpleMarkdown";
import type {
  BuiltinViewerCategory,
  FileEntry,
  TextDocument,
} from "../../types/explorer";

interface TextViewerProps {
  entry: FileEntry;
  category: "text" | "markdown" | "table";
  onDirtyChange: (dirty: boolean) => void;
  onRegisterSave: (fn: (() => Promise<boolean>) | null) => void;
  onSaved: (updated: FileEntry) => void;
  onOpenExternal: () => void;
  onToast: (msg: string, tone?: "info" | "success" | "error") => void;
}

const INITIAL_MAX_BYTES = 2 * 1024 * 1024;
const FULL_MAX_BYTES = 16 * 1024 * 1024;
const TABLE_ROW_STEP = 500;

export function TextViewer({
  entry,
  category,
  onDirtyChange,
  onRegisterSave,
  onSaved,
  onOpenExternal,
  onToast,
}: TextViewerProps) {
  const [doc, setDoc] = useState<TextDocument | null>(null);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [encoding, setEncoding] = useState<string>("UTF-8");
  const [savedEncoding, setSavedEncoding] = useState<string>("UTF-8");
  const [lineEnding, setLineEnding] = useState<"CRLF" | "LF">("LF");
  const [savedLineEnding, setSavedLineEnding] = useState<"CRLF" | "LF">("LF");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [viewTab, setViewTab] = useState<"edit" | "preview" | "split" | "table">(
    category === "markdown"
      ? "preview"
      : category === "table"
      ? "table"
      : "edit"
  );
  const [wordWrap, setWordWrap] = useState(category === "markdown");
  const [editorFontSize, setEditorFontSize] = useState(13);
  const [copied, setCopied] = useState(false);

  // Table state
  const [csvDelimiter, setCsvDelimiter] = useState<string>(
    entry.ext.toLowerCase() === "tsv" ? "\t" : ","
  );
  const [tableFilter, setTableFilter] = useState("");
  const [tableRowLimit, setTableRowLimit] = useState(TABLE_ROW_STEP);

  // Find & Replace state
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Cursor position tracking
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const loadDocument = useCallback(
    async (maxBytes = INITIAL_MAX_BYTES) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.readTextFile(entry.path, maxBytes);
        setDoc(res);
        setContent(res.content);
        setSavedContent(res.content);
        setEncoding(res.encoding || "UTF-8");
        setSavedEncoding(res.encoding || "UTF-8");
        const le = res.lineEnding === "CRLF" ? "CRLF" : "LF";
        setLineEnding(le);
        setSavedLineEnding(le);
        setCursorPos({ line: 1, col: 1 });
        setTableRowLimit(TABLE_ROW_STEP);

        if (category === "markdown") {
          setViewTab(res.content.trim().length === 0 ? "edit" : "preview");
        } else if (category === "table") {
          setViewTab("table");
        } else {
          setViewTab("edit");
        }
      } catch (err) {
        setError(String(err));
      } finally {
        setLoading(false);
      }
    },
    [category, entry.path]
  );

  useEffect(() => {
    setCsvDelimiter(entry.ext.toLowerCase() === "tsv" ? "\t" : ",");
    setTableFilter("");
    setFindOpen(false);
    loadDocument(INITIAL_MAX_BYTES);
  }, [entry.ext, entry.path, loadDocument]);

  const dirty = Boolean(
    doc &&
      !doc.isBinary &&
      !doc.truncated &&
      (content !== savedContent ||
        encoding !== savedEncoding ||
        lineEnding !== savedLineEnding)
  );

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!doc || doc.isBinary) return false;
    if (doc.readonly) {
      onToast("文件为只读属性，无法保存", "error");
      return false;
    }
    if (doc.truncated) {
      onToast("当前仅加载了部分文件内容，请先点击「加载完整文件」再保存", "error");
      return false;
    }
    setSaving(true);
    try {
      const updatedEntry = await api.writeTextFile(
        entry.path,
        content,
        encoding,
        lineEnding
      );
      setSavedContent(content);
      setSavedEncoding(encoding);
      setSavedLineEnding(lineEnding);
      setDoc((prev) =>
        prev
          ? {
              ...prev,
              byteSize: updatedEntry.size,
              encoding,
              lineEnding,
              lineCount: content ? content.split("\n").length : 1,
            }
          : prev
      );
      onSaved(updatedEntry);
      onToast(`已保存「${entry.name}」`, "success");
      return true;
    } catch (err) {
      onToast(String(err), "error");
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    content,
    doc,
    encoding,
    entry.name,
    entry.path,
    lineEnding,
    onSaved,
    onToast,
  ]);

  useEffect(() => {
    onRegisterSave(() => handleSave());
    return () => onRegisterSave(null);
  }, [handleSave, onRegisterSave]);

  // Keyboard shortcuts inside TextViewer (Ctrl+S, Ctrl+F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        handleSave();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        e.stopPropagation();
        setFindOpen(true);
        window.setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 0);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [handleSave]);

  // Find matches calculation
  const matches = useMemo(() => {
    if (!findQuery) return [];
    const hay = caseSensitive ? content : content.toLowerCase();
    const needle = caseSensitive ? findQuery : findQuery.toLowerCase();
    if (!needle) return [];
    const list: number[] = [];
    let from = 0;
    while (from <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, from);
      if (idx === -1) break;
      list.push(idx);
      from = idx + Math.max(1, needle.length);
      if (list.length >= 2000) break;
    }
    return list;
  }, [caseSensitive, content, findQuery]);

  const jumpToMatch = useCallback(
    (idx: number) => {
      if (matches.length === 0) return;
      const safeIdx = ((idx % matches.length) + matches.length) % matches.length;
      setActiveMatchIdx(safeIdx);
      const start = matches[safeIdx];
      const end = start + findQuery.length;
      if (viewTab === "preview" || viewTab === "table") {
        setViewTab("edit");
      }
      window.setTimeout(() => {
        const ta = textareaRef.current;
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(start, end);
        const before = content.slice(0, start);
        const lineNum = before.split("\n").length;
        const lineHeight = editorFontSize * 1.6;
        ta.scrollTop = Math.max(0, (lineNum - 5) * lineHeight);
        if (gutterRef.current) gutterRef.current.scrollTop = ta.scrollTop;
      }, 0);
    },
    [content, editorFontSize, findQuery.length, matches, viewTab]
  );

  const handleReplaceCurrent = () => {
    if (matches.length === 0) return;
    const safeIdx = Math.min(activeMatchIdx, matches.length - 1);
    const start = matches[safeIdx];
    const end = start + findQuery.length;
    const next = content.slice(0, start) + replaceQuery + content.slice(end);
    setContent(next);
    window.setTimeout(() => {
      const ta = textareaRef.current;
      if (ta) {
        ta.focus();
        ta.setSelectionRange(start, start + replaceQuery.length);
      }
    }, 0);
  };

  const handleReplaceAll = () => {
    if (!findQuery || matches.length === 0) return;
    if (caseSensitive) {
      setContent(content.split(findQuery).join(replaceQuery));
    } else {
      const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      setContent(content.replace(new RegExp(escaped, "gi"), () => replaceQuery));
    }
    onToast(`已替换 ${matches.length} 处匹配`, "success");
  };

  const updateCursorFromTextarea = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? 0;
    const before = content.slice(0, pos);
    const lastNl = before.lastIndexOf("\n");
    const line = before.split("\n").length;
    const col = pos - lastNl;
    setCursorPos({ line, col });
  };

  const handleTextareaKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = content.slice(0, start) + "  " + content.slice(end);
      setContent(next);
      window.setTimeout(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
        updateCursorFromTextarea();
      }, 0);
    }
  };

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(content);
      setContent(JSON.stringify(parsed, null, 2) + "\n");
      onToast("JSON 格式化完成", "success");
    } catch (err) {
      onToast(`JSON 解析失败: ${String(err)}`, "error");
    }
  };

  const handleCopyAll = () => {
    navigator.clipboard?.writeText(content).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const lineCount = useMemo(
    () => (content ? content.split("\n").length : 1),
    [content]
  );

  const parsedCsv = useMemo(() => {
    if (category !== "table" || viewTab !== "table") return null;
    return parseCsvText(content, csvDelimiter);
  }, [category, content, csvDelimiter, viewTab]);

  const filteredCsvRows = useMemo(() => {
    if (!parsedCsv) return [];
    const q = tableFilter.trim().toLowerCase();
    if (!q) return parsedCsv.rows;
    return parsedCsv.rows.filter((row) =>
      row.some((cell) => cell.toLowerCase().includes(q))
    );
  }, [parsedCsv, tableFilter]);

  const isJsonFile = ["json", "jsonc"].includes(entry.ext.toLowerCase());

  if (loading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-xs">
        <Loader2
          className="w-6 h-6 animate-spin"
          style={{ color: "var(--fm-accent)" }}
        />
        <span style={{ color: "var(--fm-text-muted)" }}>
          正在读取文件内容...
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-xs text-center">
        <AlertCircle className="w-9 h-9 text-red-500" />
        <div className="font-semibold text-sm">无法读取文件</div>
        <div
          className="max-w-md break-all"
          style={{ color: "var(--fm-text-muted)" }}
        >
          {error}
        </div>
        <div className="flex items-center gap-2 mt-1">
          <button
            type="button"
            onClick={() => loadDocument(INITIAL_MAX_BYTES)}
            className="px-3 py-1.5 rounded-lg border fm-hover flex items-center gap-1.5"
            style={{ borderColor: "var(--fm-border-strong)" }}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>重试</span>
          </button>
          <button
            type="button"
            onClick={onOpenExternal}
            className="px-3 py-1.5 rounded-lg fm-btn-primary font-medium"
          >
            用系统默认程序打开
          </button>
        </div>
      </div>
    );
  }

  if (doc?.isBinary) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-xs text-center">
        <AlertTriangle className="w-9 h-9 text-amber-500" />
        <div className="font-semibold text-sm">检测到二进制内容</div>
        <div style={{ color: "var(--fm-text-muted)" }}>
          该文件包含空字节或非文本数据（{formatBytes(doc.byteSize)}），为避免损坏数据已禁用内置文本编辑。
        </div>
        <button
          type="button"
          onClick={onOpenExternal}
          className="px-3.5 py-2 rounded-lg fm-btn-primary font-medium mt-1"
        >
          用系统默认程序打开
        </button>
      </div>
    );
  }

  const showEditor =
    viewTab === "edit" || viewTab === "split";
  const showMarkdownPreview =
    category === "markdown" && (viewTab === "preview" || viewTab === "split");

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden text-xs">
      {/* Sub-toolbar */}
      <div
        className="px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          borderColor: "var(--fm-border)",
          background: "var(--fm-surface)",
        }}
      >
        {/* Left group: View mode tabs & actions */}
        <div className="flex flex-wrap items-center gap-1.5">
          {category === "markdown" && (
            <div
              className="flex items-center p-0.5 rounded-lg border"
              style={{ borderColor: "var(--fm-border)" }}
            >
              {(
                [
                  { id: "preview", label: "预览", icon: Eye },
                  { id: "edit", label: "编辑", icon: Pencil },
                  { id: "split", label: "分屏", icon: SplitSquareHorizontal },
                ] as const
              ).map(({ id, label, icon: Icon }) => {
                const active = viewTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setViewTab(id)}
                    className="px-2.5 py-1 rounded-md flex items-center gap-1 transition"
                    style={
                      active
                        ? {
                            background: "var(--fm-accent-soft)",
                            color: "var(--fm-accent)",
                            fontWeight: 600,
                          }
                        : { color: "var(--fm-text-muted)" }
                    }
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {category === "table" && (
            <div
              className="flex items-center p-0.5 rounded-lg border"
              style={{ borderColor: "var(--fm-border)" }}
            >
              <button
                type="button"
                onClick={() => setViewTab("table")}
                className="px-2.5 py-1 rounded-md flex items-center gap-1 transition"
                style={
                  viewTab === "table"
                    ? {
                        background: "var(--fm-accent-soft)",
                        color: "var(--fm-accent)",
                        fontWeight: 600,
                      }
                    : { color: "var(--fm-text-muted)" }
                }
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>表格视图</span>
              </button>
              <button
                type="button"
                onClick={() => setViewTab("edit")}
                className="px-2.5 py-1 rounded-md flex items-center gap-1 transition"
                style={
                  viewTab === "edit"
                    ? {
                        background: "var(--fm-accent-soft)",
                        color: "var(--fm-accent)",
                        fontWeight: 600,
                      }
                    : { color: "var(--fm-text-muted)" }
                }
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>源码编辑</span>
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={!dirty || saving || Boolean(doc?.readonly) || Boolean(doc?.truncated)}
            onClick={handleSave}
            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 font-medium transition ${
              dirty
                ? "fm-btn-primary"
                : "border fm-hover disabled:opacity-45"
            }`}
            style={dirty ? undefined : { borderColor: "var(--fm-border-strong)" }}
            title="保存更改 (Ctrl+S)"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{dirty ? "保存*" : "已保存"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setFindOpen((v) => !v);
              window.setTimeout(() => {
                findInputRef.current?.focus();
              }, 0);
            }}
            className="px-2.5 py-1.5 rounded-lg border fm-hover flex items-center gap-1.5 transition"
            style={
              findOpen
                ? {
                    borderColor: "var(--fm-accent)",
                    background: "var(--fm-accent-soft)",
                    color: "var(--fm-accent)",
                  }
                : { borderColor: "var(--fm-border)" }
            }
            title="查找与替换 (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
            <span>查找</span>
          </button>

          {isJsonFile && (
            <button
              type="button"
              onClick={handleFormatJson}
              className="px-2.5 py-1.5 rounded-lg border fm-hover flex items-center gap-1.5 transition"
              style={{ borderColor: "var(--fm-border)" }}
              title="格式化 JSON"
            >
              <Braces className="w-3.5 h-3.5" />
              <span>格式化</span>
            </button>
          )}
        </div>

        {/* Right group: editor display controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {viewTab === "table" && (
            <>
              <div className="relative flex items-center">
                <Search
                  className="w-3.5 h-3.5 absolute left-2 pointer-events-none"
                  style={{ color: "var(--fm-text-subtle)" }}
                />
                <input
                  type="text"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  placeholder="筛选表格..."
                  className="pl-7 pr-2 py-1 rounded-lg border bg-transparent outline-none w-40"
                  style={{ borderColor: "var(--fm-border)" }}
                />
              </div>
              <select
                value={csvDelimiter}
                onChange={(e) => setCsvDelimiter(e.target.value)}
                className="px-2 py-1 rounded-lg border bg-transparent outline-none cursor-pointer"
                style={{
                  borderColor: "var(--fm-border)",
                  background: "var(--fm-surface-solid)",
                }}
                title="分隔符"
              >
                <option value=",">逗号 (,)</option>
                <option value={"\t"}>制表符 (Tab)</option>
                <option value=";">分号 (;)</option>
              </select>
            </>
          )}

          {showEditor && (
            <>
              <button
                type="button"
                onClick={() => setWordWrap((v) => !v)}
                className="px-2 py-1.5 rounded-lg border fm-hover flex items-center gap-1 transition"
                style={
                  wordWrap
                    ? {
                        borderColor: "var(--fm-accent)",
                        background: "var(--fm-accent-soft)",
                        color: "var(--fm-accent)",
                      }
                    : { borderColor: "var(--fm-border)" }
                }
                title="切换自动换行"
              >
                <WrapText className="w-3.5 h-3.5" />
                <span>换行</span>
              </button>

              <div
                className="flex items-center rounded-lg border overflow-hidden"
                style={{ borderColor: "var(--fm-border)" }}
              >
                <button
                  type="button"
                  onClick={() => setEditorFontSize((s) => Math.max(11, s - 1))}
                  className="px-2 py-1 fm-hover"
                  title="减小代码字号"
                >
                  A-
                </button>
                <span
                  className="px-1.5 font-mono text-[11px]"
                  style={{ color: "var(--fm-text-subtle)" }}
                >
                  {editorFontSize}
                </span>
                <button
                  type="button"
                  onClick={() => setEditorFontSize((s) => Math.min(20, s + 1))}
                  className="px-2 py-1 fm-hover"
                  title="增大代码字号"
                >
                  A+
                </button>
              </div>
            </>
          )}

          <button
            type="button"
            onClick={handleCopyAll}
            className="px-2.5 py-1.5 rounded-lg border fm-hover flex items-center gap-1 transition"
            style={{ borderColor: "var(--fm-border)" }}
            title="复制全文"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>复制</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => loadDocument(INITIAL_MAX_BYTES)}
            className="px-2 py-1.5 rounded-lg border fm-hover flex items-center gap-1 transition"
            style={{ borderColor: "var(--fm-border)" }}
            title="从磁盘重新加载"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Warning banners */}
      {doc?.readonly && (
        <div
          className="px-3 py-1.5 border-b flex items-center gap-2 text-[11px]"
          style={{
            borderColor: "var(--fm-border)",
            background: "rgba(245, 158, 11, 0.12)",
            color: "#d97706",
          }}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>当前文件为只读属性，仅支持查看或复制，无法直接保存修改。</span>
        </div>
      )}

      {doc?.truncated && (
        <div
          className="px-3 py-1.5 border-b flex items-center justify-between gap-2 text-[11px]"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-accent-soft)",
            color: "var(--fm-accent)",
          }}
        >
          <span>
            文件较大（{formatBytes(doc.byteSize)}），当前仅安全加载前 2 MB，编辑保存已锁定。
          </span>
          <button
            type="button"
            onClick={() => loadDocument(FULL_MAX_BYTES)}
            className="px-2 py-0.5 rounded font-medium underline cursor-pointer shrink-0"
          >
            加载最多 16 MB
          </button>
        </div>
      )}

      {/* Find & Replace Bar */}
      {findOpen && (
        <div
          className="px-3 py-2 border-b flex flex-wrap items-center gap-2 shrink-0"
          style={{
            borderColor: "var(--fm-border)",
            background: "var(--fm-code-bg)",
          }}
        >
          <div className="flex items-center gap-1.5">
            <Search
              className="w-3.5 h-3.5"
              style={{ color: "var(--fm-text-subtle)" }}
            />
            <input
              ref={findInputRef}
              type="text"
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setFindOpen(false);
                }
              }}
              placeholder="查找文本..."
              className="px-2 py-1 rounded-lg border bg-transparent outline-none w-48"
              style={{ borderColor: "var(--fm-border-strong)" }}
            />
            <button
              type="button"
              onClick={() => setCaseSensitive((v) => !v)}
              className="px-1.5 py-1 rounded border font-mono text-[11px]"
              style={
                caseSensitive
                  ? {
                      borderColor: "var(--fm-accent)",
                      background: "var(--fm-accent-soft)",
                      color: "var(--fm-accent)",
                    }
                  : { borderColor: "var(--fm-border)", color: "var(--fm-text-subtle)" }
              }
              title="区分大小写"
            >
              Aa
            </button>
            <span
              className="font-mono text-[11px] min-w-[54px] text-center"
              style={{ color: "var(--fm-text-subtle)" }}
            >
              {findQuery
                ? matches.length > 0
                  ? `${Math.min(activeMatchIdx + 1, matches.length)}/${matches.length}`
                  : "0/0"
                : "--"}
            </span>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={() => jumpToMatch(activeMatchIdx - 1)}
              className="p-1 rounded fm-hover disabled:opacity-35"
              title="上一个 (Shift+Enter)"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={() => jumpToMatch(activeMatchIdx + 1)}
              className="p-1 rounded fm-hover disabled:opacity-35"
              title="下一个 (Enter)"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <Replace
              className="w-3.5 h-3.5"
              style={{ color: "var(--fm-text-subtle)" }}
            />
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="替换为..."
              className="px-2 py-1 rounded-lg border bg-transparent outline-none w-44"
              style={{ borderColor: "var(--fm-border-strong)" }}
            />
            <button
              type="button"
              disabled={matches.length === 0 || Boolean(doc?.readonly) || Boolean(doc?.truncated)}
              onClick={handleReplaceCurrent}
              className="px-2 py-1 rounded-lg border fm-hover disabled:opacity-35"
              style={{ borderColor: "var(--fm-border)" }}
            >
              替换
            </button>
            <button
              type="button"
              disabled={matches.length === 0 || Boolean(doc?.readonly) || Boolean(doc?.truncated)}
              onClick={handleReplaceAll}
              className="px-2 py-1 rounded-lg border fm-hover disabled:opacity-35"
              style={{ borderColor: "var(--fm-border)" }}
            >
              全部替换
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFindOpen(false)}
            className="ml-auto p-1 rounded fm-hover"
            title="关闭查找栏"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Table View */}
        {viewTab === "table" && parsedCsv && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="flex-1 overflow-auto fm-scroll">
              {parsedCsv.headers.length === 0 ? (
                <div
                  className="p-8 text-center"
                  style={{ color: "var(--fm-text-subtle)" }}
                >
                  表格为空
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead
                    className="sticky top-0 z-10"
                    style={{ background: "var(--fm-surface-solid)" }}
                  >
                    <tr
                      className="border-b"
                      style={{ borderColor: "var(--fm-border-strong)" }}
                    >
                      <th
                        className="px-3 py-2 text-right font-mono w-12 select-none border-r"
                        style={{
                          borderColor: "var(--fm-border)",
                          color: "var(--fm-text-subtle)",
                          background: "var(--fm-code-bg)",
                        }}
                      >
                        #
                      </th>
                      {parsedCsv.headers.map((h, ci) => (
                        <th
                          key={ci}
                          className="px-3 py-2 text-left font-semibold border-r whitespace-nowrap"
                          style={{
                            borderColor: "var(--fm-border)",
                            background: "var(--fm-code-bg)",
                          }}
                        >
                          {h || `列 ${ci + 1}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCsvRows.slice(0, tableRowLimit).map((row, ri) => (
                      <tr
                        key={ri}
                        className="border-b fm-hover"
                        style={{ borderColor: "var(--fm-border)" }}
                      >
                        <td
                          className="px-3 py-1.5 text-right font-mono select-none border-r"
                          style={{
                            borderColor: "var(--fm-border)",
                            color: "var(--fm-text-subtle)",
                          }}
                        >
                          {ri + 1}
                        </td>
                        {parsedCsv.headers.map((_, ci) => (
                          <td
                            key={ci}
                            className="px-3 py-1.5 border-r max-w-xs truncate select-text"
                            style={{ borderColor: "var(--fm-border)" }}
                            title={row[ci] || ""}
                          >
                            {row[ci] || ""}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {filteredCsvRows.length > tableRowLimit && (
              <div
                className="px-3 py-1.5 border-t flex items-center justify-between text-[11px]"
                style={{
                  borderColor: "var(--fm-border)",
                  background: "var(--fm-surface)",
                }}
              >
                <span style={{ color: "var(--fm-text-muted)" }}>
                  当前显示 {tableRowLimit} / {filteredCsvRows.length} 行
                </span>
                <button
                  type="button"
                  onClick={() => setTableRowLimit((n) => n + TABLE_ROW_STEP)}
                  className="px-2.5 py-1 rounded border fm-hover font-medium"
                  style={{ borderColor: "var(--fm-border-strong)" }}
                >
                  再加载 {TABLE_ROW_STEP} 行
                </button>
              </div>
            )}
          </div>
        )}

        {/* Code / Text Editor */}
        {showEditor && (
          <div
            className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
              showMarkdownPreview ? "border-r" : ""
            }`}
            style={{
              borderColor: "var(--fm-border)",
              background: "var(--fm-code-bg)",
            }}
          >
            {/* Synchronized line number gutter */}
            <div
              ref={gutterRef}
              className="py-3 px-2.5 text-right font-mono select-none overflow-hidden shrink-0 border-r"
              style={{
                borderColor: "var(--fm-border)",
                color: "var(--fm-text-subtle)",
                fontSize: `${editorFontSize}px`,
                lineHeight: 1.6,
                minWidth: `${Math.max(3, String(lineCount).length + 1)}ch`,
              }}
            >
              {Array.from({ length: Math.min(lineCount, 15000) }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
              {lineCount > 15000 && <div>...</div>}
            </div>

            <textarea
              ref={textareaRef}
              value={content}
              readOnly={Boolean(doc?.readonly) || Boolean(doc?.truncated)}
              spellCheck={false}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              onKeyUp={updateCursorFromTextarea}
              onClick={updateCursorFromTextarea}
              onScroll={(e) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
              wrap={wordWrap ? "soft" : "off"}
              className="flex-1 w-full h-full p-3 bg-transparent outline-none resize-none font-mono fm-scroll select-text"
              style={{
                fontSize: `${editorFontSize}px`,
                lineHeight: 1.6,
                color: "var(--fm-text)",
                whiteSpace: wordWrap ? "pre-wrap" : "pre",
                overflowWrap: wordWrap ? "anywhere" : "normal",
              }}
            />
          </div>
        )}

        {/* Markdown Preview */}
        {showMarkdownPreview && (
          <div
            className="flex-1 min-w-0 min-h-0 overflow-y-auto fm-scroll p-6"
            style={{ background: "var(--fm-surface-solid)" }}
          >
            <div className="max-w-3xl mx-auto">
              <SimpleMarkdown content={content} baseDir={entry.parentPath} />
            </div>
          </div>
        )}
      </div>

      {/* Editor Status Bar */}
      <div
        className="px-3 py-1.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0"
        style={{
          borderColor: "var(--fm-border)",
          background: "var(--fm-surface)",
          color: "var(--fm-text-subtle)",
        }}
      >
        <div className="flex items-center gap-3 font-mono">
          <span>
            行 {cursorPos.line}, 列 {cursorPos.col}
          </span>
          <span>共 {lineCount.toLocaleString()} 行</span>
          <span>{content.length.toLocaleString()} 字符</span>
          {parsedCsv && viewTab === "table" && (
            <span>
              {parsedCsv.rows.length} 行 × {parsedCsv.headers.length} 列
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1">
            <span>换行符</span>
            <select
              value={lineEnding}
              disabled={Boolean(doc?.readonly) || Boolean(doc?.truncated)}
              onChange={(e) =>
                setLineEnding(e.target.value === "CRLF" ? "CRLF" : "LF")
              }
              className="px-1.5 py-0.5 rounded border font-mono outline-none cursor-pointer"
              style={{
                borderColor: "var(--fm-border)",
                background: "var(--fm-surface-solid)",
                color: "var(--fm-text)",
              }}
            >
              <option value="CRLF">CRLF</option>
              <option value="LF">LF</option>
            </select>
          </label>

          <label className="flex items-center gap-1">
            <span>编码</span>
            <select
              value={encoding}
              disabled={Boolean(doc?.readonly) || Boolean(doc?.truncated)}
              onChange={(e) => setEncoding(e.target.value)}
              className="px-1.5 py-0.5 rounded border font-mono outline-none cursor-pointer"
              style={{
                borderColor: "var(--fm-border)",
                background: "var(--fm-surface-solid)",
                color: "var(--fm-text)",
              }}
            >
              <option value="UTF-8">UTF-8</option>
              <option value="UTF-8 BOM">UTF-8 BOM</option>
              <option value="GBK">GBK</option>
              <option value="UTF-16 LE">UTF-16 LE</option>
              <option value="UTF-16 BE">UTF-16 BE</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

export type TextCategory = Extract<
  BuiltinViewerCategory,
  "text" | "markdown" | "table"
>;
