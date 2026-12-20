/**
 * Zero-dependency browser/Node OOXML (.xlsx / .xlsm) workbook reader for FileViewer.
 *
 * Parses standard ZIP Central Directory entries via Web `DecompressionStream("deflate-raw")`
 * and `DOMParser`, preserving sheet names, shared/inline strings, formatted numbers/dates/percents,
 * live formula tooltips (`<f>`), merged cell spans, bold/blue styling, and yellow highlight fills
 * (`#FFF2CC`) without executing scripts or adding external npm dependencies.
 */

export type XlsxCellTone = "default" | "header" | "warning" | "muted" | "error";

export interface XlsxCell {
  readonly text: string;
  readonly formula?: string;
  readonly align?: "left" | "right" | "center";
  readonly bold?: boolean;
  readonly inputBlue?: boolean;
  readonly tone?: XlsxCellTone;
  readonly colSpan?: number;
  readonly rowSpan?: number;
  readonly hiddenByMerge?: boolean;
}

export interface XlsxRow {
  /** 1-based Excel row number. */
  readonly rowNumber: number;
  readonly cells: readonly XlsxCell[];
}

export interface XlsxSheet {
  readonly name: string;
  readonly colCount: number;
  readonly rows: readonly XlsxRow[];
  readonly totalRows: number;
  readonly formulaCount: number;
  readonly warningCount: number;
}

export interface XlsxWorkbook {
  readonly sheets: readonly XlsxSheet[];
}

const MAX_ARCHIVE_BYTES = 35 * 1024 * 1024;
const MAX_XML_TOTAL_BYTES = 45 * 1024 * 1024;
const MAX_COLUMNS = 120;
const MAX_PARSED_ROWS_PER_SHEET = 5000;

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

interface ZipEntryMeta {
  readonly name: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly localHeaderOffset: number;
}

export function isPreviewableXlsxName(name: string): boolean {
  const clean = name.trim().toLowerCase();
  return clean.endsWith(".xlsx") || clean.endsWith(".xlsm");
}

export function excelColLabel(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || "A";
}

function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Za-z]+)(\d+)$/.exec(ref.trim());
  if (!m || !m[1] || !m[2]) return null;
  const letters = m[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  const row = Number.parseInt(m[2], 10);
  if (!Number.isFinite(row) || row < 1 || col < 1) return null;
  return { col: col - 1, row: row - 1 };
}

function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntryMeta> {
  if (bytes.byteLength < 22) {
    throw new Error("Invalid .xlsx archive (too short)");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEocd = Math.max(0, bytes.byteLength - 65557);
  let eocdOffset = -1;
  for (let pos = bytes.byteLength - 22; pos >= minEocd; pos--) {
    if (view.getUint32(pos, true) === EOCD_SIG) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Invalid .xlsx archive (missing ZIP directory)");
  }
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error("ZIP64 workbooks are not supported in inline preview");
  }
  if (cdOffset + cdSize > bytes.byteLength) {
    throw new Error("Corrupted .xlsx ZIP central directory");
  }

  const decoder = new TextDecoder("utf-8");
  const entries = new Map<string, ZipEntryMeta>();
  let ptr = cdOffset;
  const end = cdOffset + cdSize;
  for (let i = 0; i < totalEntries && ptr + 46 <= end; i++) {
    if (view.getUint32(ptr, true) !== CEN_SIG) {
      throw new Error("Corrupted .xlsx central directory entry");
    }
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const uncompressedSize = view.getUint32(ptr + 24, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    if (ptr + 46 + nameLen > bytes.byteLength) break;
    const rawName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    const normalized = rawName.replace(/^\/+/, "");
    entries.set(normalized, {
      name: normalized,
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(compressed: Uint8Array, expectedSize: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is unavailable in this browser");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const writePromise = writer
    .write(new Uint8Array(compressed))
    .then(() => writer.close())
    .catch(() => undefined);

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_XML_TOTAL_BYTES) {
        await reader.cancel();
        throw new Error("Workbook XML exceeds safe inline preview size");
      }
      chunks.push(value);
    }
  }
  await writePromise;
  if (chunks.length === 1 && chunks[0]) return chunks[0];
  const out = new Uint8Array(Math.max(total, expectedSize > 0 && expectedSize === total ? expectedSize : total));
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.subarray(0, total);
}

async function extractEntryText(
  archive: Uint8Array,
  entry: ZipEntryMeta,
  budget: { used: number },
): Promise<string> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const loc = entry.localHeaderOffset;
  if (loc + 30 > archive.byteLength || view.getUint32(loc, true) !== LOC_SIG) {
    throw new Error(`Invalid local ZIP header for ${entry.name}`);
  }
  const nameLen = view.getUint16(loc + 26, true);
  const extraLen = view.getUint16(loc + 28, true);
  const dataStart = loc + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > archive.byteLength) {
    throw new Error(`Truncated ZIP entry ${entry.name}`);
  }
  const slice = archive.subarray(dataStart, dataEnd);
  let raw: Uint8Array;
  if (entry.method === 0) {
    raw = slice;
  } else if (entry.method === 8) {
    raw = await inflateRaw(slice, entry.uncompressedSize);
  } else {
    throw new Error(`Unsupported ZIP compression method ${entry.method}`);
  }
  budget.used += raw.byteLength;
  if (budget.used > MAX_XML_TOTAL_BYTES) {
    throw new Error("Workbook exceeds inline preview memory limit");
  }
  return new TextDecoder("utf-8").decode(raw);
}

function parseXml(xmlText: string): Document {
  const doc = new DOMParser().parseFromString(xmlText, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error("Malformed XML inside .xlsx workbook");
  }
  return doc;
}

function childrenByLocal(parent: Element | Document, local: string): Element[] {
  const out: Element[] = [];
  const children = parent.children;
  for (let i = 0; i < children.length; i++) {
    const el = children[i];
    if (el && el.localName === local) out.push(el);
  }
  return out;
}

function descendantsByLocal(root: Element | Document, local: string): Element[] {
  const all = root.getElementsByTagName("*");
  const out: Element[] = [];
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el && el.localName === local) out.push(el);
  }
  return out;
}

function attrByLocal(el: Element, local: string): string | null {
  const exact = el.getAttribute(local);
  if (exact !== null) return exact;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (a && a.localName === local) return a.value;
  }
  return null;
}

function extractRichText(container: Element): string {
  const directT = childrenByLocal(container, "t");
  if (directT.length > 0) {
    return directT.map((t) => t.textContent ?? "").join("");
  }
  const runs = childrenByLocal(container, "r");
  if (runs.length > 0) {
    return runs
      .map((r) =>
        childrenByLocal(r, "t")
          .map((t) => t.textContent ?? "")
          .join(""),
      )
      .join("");
  }
  // Fallback ignoring phonetic runs <rPh>
  const parts: string[] = [];
  const walk = (node: Element) => {
    if (node.localName === "rPh") return;
    if (node.localName === "t") {
      parts.push(node.textContent ?? "");
      return;
    }
    for (let i = 0; i < node.children.length; i++) {
      const ch = node.children[i];
      if (ch) walk(ch);
    }
  };
  walk(container);
  return parts.join("");
}

function parseSharedStrings(xmlText: string): string[] {
  const doc = parseXml(xmlText);
  const root = doc.documentElement;
  if (!root) return [];
  return childrenByLocal(root, "si").map(extractRichText);
}

interface CellStyleResolved {
  readonly numFmtId: number;
  readonly numFmtCode: string | null;
  readonly bold: boolean;
  readonly inputBlue: boolean;
  readonly tone: XlsxCellTone;
  readonly align: "left" | "right" | "center" | null;
}

function normalizeArgbHex(raw: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^#/, "").toUpperCase();
  if (clean.length === 8) return clean.slice(2);
  if (clean.length === 6) return clean;
  return null;
}

function classifyFillTone(hex6: string | null): XlsxCellTone {
  if (!hex6 || hex6 === "FFFFFF" || hex6 === "000000") return "default";
  const r = Number.parseInt(hex6.slice(0, 2), 16);
  const g = Number.parseInt(hex6.slice(2, 4), 16);
  const b = Number.parseInt(hex6.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return "default";
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (lum < 0.36) return "header";
  // Yellow / amber highlight fills (#FFF2CC, #FFFF00, #FFE699, #FCF8E3)
  if (r >= 235 && g >= 215 && b <= 215 && r - b >= 28) return "warning";
  // Neutral grey excluded rows (#F2F2F2, #EDEDED, #E5E7EB)
  if (Math.abs(r - g) <= 8 && Math.abs(g - b) <= 8 && r >= 215 && r <= 246) return "muted";
  return "default";
}

function isBlueFont(hex6: string | null): boolean {
  if (!hex6) return false;
  const r = Number.parseInt(hex6.slice(0, 2), 16);
  const g = Number.parseInt(hex6.slice(2, 4), 16);
  const b = Number.parseInt(hex6.slice(4, 6), 16);
  return Number.isFinite(b) && b >= 110 && b - r >= 60 && r <= 70;
}

function parseStyles(xmlText: string | null): CellStyleResolved[] {
  if (!xmlText) return [];
  const doc = parseXml(xmlText);
  const root = doc.documentElement;
  if (!root) return [];

  const numFmts = new Map<number, string>();
  const numFmtsEl = childrenByLocal(root, "numFmts")[0];
  if (numFmtsEl) {
    for (const nf of childrenByLocal(numFmtsEl, "numFmt")) {
      const id = Number.parseInt(nf.getAttribute("numFmtId") ?? "", 10);
      const code = nf.getAttribute("formatCode");
      if (Number.isFinite(id) && code) numFmts.set(id, code);
    }
  }

  const fonts: { bold: boolean; blue: boolean }[] = [];
  const fontsEl = childrenByLocal(root, "fonts")[0];
  if (fontsEl) {
    for (const f of childrenByLocal(fontsEl, "font")) {
      const bEl = childrenByLocal(f, "b")[0];
      const bold = Boolean(bEl && bEl.getAttribute("val") !== "0" && bEl.getAttribute("val") !== "false");
      const colorEl = childrenByLocal(f, "color")[0];
      const hex = normalizeArgbHex(colorEl?.getAttribute("rgb") ?? null);
      fonts.push({ bold, blue: isBlueFont(hex) });
    }
  }

  const fills: XlsxCellTone[] = [];
  const fillsEl = childrenByLocal(root, "fills")[0];
  if (fillsEl) {
    for (const fl of childrenByLocal(fillsEl, "fill")) {
      const pf = childrenByLocal(fl, "patternFill")[0];
      const pType = pf?.getAttribute("patternType") ?? "";
      if (!pf || pType !== "solid") {
        fills.push("default");
        continue;
      }
      const fg = childrenByLocal(pf, "fgColor")[0];
      const hex = normalizeArgbHex(fg?.getAttribute("rgb") ?? null);
      fills.push(classifyFillTone(hex));
    }
  }

  const resolved: CellStyleResolved[] = [];
  const cellXfsEl = childrenByLocal(root, "cellXfs")[0];
  if (cellXfsEl) {
    for (const xf of childrenByLocal(cellXfsEl, "xf")) {
      const numFmtId = Number.parseInt(xf.getAttribute("numFmtId") ?? "0", 10) || 0;
      const fontId = Number.parseInt(xf.getAttribute("fontId") ?? "0", 10) || 0;
      const fillId = Number.parseInt(xf.getAttribute("fillId") ?? "0", 10) || 0;
      const alignEl = childrenByLocal(xf, "alignment")[0];
      const horiz = alignEl?.getAttribute("horizontal") ?? null;
      const align =
        horiz === "center" ? "center" : horiz === "right" ? "right" : horiz === "left" ? "left" : null;
      const font = fonts[fontId];
      const tone = fills[fillId] ?? "default";
      resolved.push({
        numFmtId,
        numFmtCode: numFmts.get(numFmtId) ?? null,
        bold: font?.bold ?? false,
        inputBlue: tone === "header" ? false : (font?.blue ?? false),
        tone,
        align,
      });
    }
  }
  return resolved;
}

function isDateFormat(numFmtId: number, code: string | null): boolean {
  if ((numFmtId >= 14 && numFmtId <= 22) || (numFmtId >= 45 && numFmtId <= 47)) return true;
  if (!code) return false;
  const cleaned = code
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "")
    .split(";")[0] ?? "";
  return /[dmyDMY]/.test(cleaned) && !/[#0]/.test(cleaned);
}

function isPercentFormat(numFmtId: number, code: string | null): boolean {
  if (numFmtId === 9 || numFmtId === 10) return true;
  if (!code) return false;
  const primary = code.replace(/"[^"]*"/g, "").split(";")[0] ?? "";
  return primary.includes("%");
}

function formatExcelDate(serial: number): string {
  // Excel 1900 date system (accounting for 1900 leap-year bug at serial 60)
  const utcDays = Math.floor(serial - 25569);
  const ms = utcDays * 86400 * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function formatNumericValue(raw: string, style: CellStyleResolved | undefined): string {
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  const fmtId = style?.numFmtId ?? 0;
  const code = style?.numFmtCode ?? null;

  if (isDateFormat(fmtId, code) && num > 1 && num < 2958465) {
    return formatExcelDate(num);
  }
  if (isPercentFormat(fmtId, code)) {
    const pct = num * 100;
    const digits = fmtId === 9 ? 0 : 2;
    return (
      new Intl.NumberFormat("ru-RU", {
        minimumFractionDigits: Number.isInteger(pct) ? 0 : Math.min(digits, 2),
        maximumFractionDigits: 2,
      }).format(pct) + "%"
    );
  }

  // Clean IEEE-754 noise like 295.60000000000002 while keeping up to 4 significant decimals
  const rounded = Math.round(num * 100000) / 100000;
  const isInt = Number.isInteger(rounded);
  const wantsTwoDecimals =
    fmtId === 2 ||
    fmtId === 4 ||
    fmtId === 39 ||
    fmtId === 40 ||
    (code !== null && /\.00/.test(code));

  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: wantsTwoDecimals && !isInt ? 2 : 0,
    maximumFractionDigits: isInt ? 0 : 4,
  }).format(rounded);
}

function resolveZipTarget(target: string): string {
  const clean = target.trim().replace(/\\/g, "/");
  if (clean.startsWith("/")) return clean.replace(/^\/+/, "");
  const parts = ("xl/" + clean).split("/");
  const stack: string[] = [];
  for (const p of parts) {
    if (!p || p === ".") continue;
    if (p === "..") stack.pop();
    else stack.push(p);
  }
  return stack.join("/");
}

function parseWorksheet(
  name: string,
  xmlText: string,
  sharedStrings: readonly string[],
  styles: readonly CellStyleResolved[],
): XlsxSheet {
  const doc = parseXml(xmlText);
  const root = doc.documentElement;
  if (!root) {
    return { name, colCount: 0, rows: [], totalRows: 0, formulaCount: 0, warningCount: 0 };
  }

  // Merge spans mapped by top-left "row:col"
  const mergeTopLeft = new Map<string, { colSpan: number; rowSpan: number }>();
  const mergedCovered = new Set<string>();
  const mergeCellsEl = childrenByLocal(root, "mergeCells")[0];
  if (mergeCellsEl) {
    for (const mc of childrenByLocal(mergeCellsEl, "mergeCell")) {
      const ref = mc.getAttribute("ref");
      if (!ref) continue;
      const [startRef, endRef] = ref.split(":");
      if (!startRef || !endRef) continue;
      const start = parseCellRef(startRef);
      const end = parseCellRef(endRef);
      if (!start || !end) continue;
      const c1 = Math.min(start.col, end.col);
      const c2 = Math.min(Math.max(start.col, end.col), MAX_COLUMNS - 1);
      const r1 = Math.min(start.row, end.row);
      const r2 = Math.min(Math.max(start.row, end.row), MAX_PARSED_ROWS_PER_SHEET - 1);
      if (c2 > c1 || r2 > r1) {
        mergeTopLeft.set(`${r1}:${c1}`, { colSpan: c2 - c1 + 1, rowSpan: r2 - r1 + 1 });
        for (let rr = r1; rr <= r2; rr++) {
          for (let cc = c1; cc <= c2; cc++) {
            if (rr !== r1 || cc !== c1) mergedCovered.add(`${rr}:${cc}`);
          }
        }
      }
    }
  }

  const sheetData = childrenByLocal(root, "sheetData")[0];
  const rowEls = sheetData ? childrenByLocal(sheetData, "row") : descendantsByLocal(root, "row");
  const totalRows = rowEls.length;

  let maxColUsed = -1;
  let formulaCount = 0;
  let warningCount = 0;
  const sparseRows: { rowIndex: number; cells: Map<number, XlsxCell> }[] = [];

  for (let idx = 0; idx < rowEls.length && sparseRows.length < MAX_PARSED_ROWS_PER_SHEET; idx++) {
    const rowEl = rowEls[idx];
    if (!rowEl) continue;
    const rAttr = Number.parseInt(rowEl.getAttribute("r") ?? "", 10);
    const rowIndex = Number.isFinite(rAttr) && rAttr >= 1 ? rAttr - 1 : idx;
    const cellMap = new Map<number, XlsxCell>();
    let nextCol = 0;
    let rowHasContent = false;

    const cEls = childrenByLocal(rowEl, "c");
    for (let cIdx = 0; cIdx < cEls.length; cIdx++) {
      const cEl = cEls[cIdx];
      if (!cEl) continue;
      const refAttr = cEl.getAttribute("r");
      const parsedPos = refAttr ? parseCellRef(refAttr) : null;
      const colIndex = parsedPos ? parsedPos.col : nextCol;
      nextCol = colIndex + 1;
      if (colIndex >= MAX_COLUMNS) continue;

      const sIdx = Number.parseInt(cEl.getAttribute("s") ?? "", 10);
      const style = Number.isFinite(sIdx) ? styles[sIdx] : undefined;
      const cellType = cEl.getAttribute("t") ?? "n";
      const fEl = childrenByLocal(cEl, "f")[0];
      const vEl = childrenByLocal(cEl, "v")[0];
      const isEl = childrenByLocal(cEl, "is")[0];

      const formulaText = fEl?.textContent?.trim() || undefined;
      if (formulaText) formulaCount++;

      const rawVal = vEl?.textContent ?? "";
      let text = "";
      let tone: XlsxCellTone = style?.tone ?? "default";
      let align: "left" | "right" | "center" = style?.align ?? "left";

      if (cellType === "s") {
        const ssIdx = Number.parseInt(rawVal, 10);
        text = Number.isFinite(ssIdx) ? (sharedStrings[ssIdx] ?? "") : "";
      } else if (cellType === "inlineStr") {
        text = isEl ? extractRichText(isEl) : "";
      } else if (cellType === "str") {
        text = rawVal;
      } else if (cellType === "b") {
        text = rawVal === "1" || rawVal.toLowerCase() === "true" ? "TRUE" : "FALSE";
        align = style?.align ?? "center";
      } else if (cellType === "e") {
        text = rawVal || "#ERR!";
        tone = "error";
        align = style?.align ?? "center";
      } else if (rawVal.trim() !== "") {
        text = formatNumericValue(rawVal.trim(), style);
        align = style?.align ?? "right";
      } else if (formulaText) {
        text = `=${formulaText}`;
      }

      if (tone === "warning") warningCount++;

      const mergeKey = `${rowIndex}:${colIndex}`;
      const span = mergeTopLeft.get(mergeKey);
      const hidden = mergedCovered.has(mergeKey);
      const meaningful =
        text.trim() !== "" ||
        Boolean(formulaText) ||
        tone === "warning" ||
        tone === "error" ||
        Boolean(span);

      if (meaningful || hidden) {
        if (meaningful) {
          rowHasContent = true;
          const rightmost = span ? Math.min(MAX_COLUMNS - 1, colIndex + span.colSpan - 1) : colIndex;
          if (rightmost > maxColUsed) maxColUsed = rightmost;
        }
        cellMap.set(colIndex, {
          text,
          formula: formulaText,
          align,
          bold: style?.bold || tone === "header",
          inputBlue: style?.inputBlue,
          tone,
          colSpan: span?.colSpan,
          rowSpan: span?.rowSpan,
          hiddenByMerge: hidden || undefined,
        });
      }
    }

    if (rowHasContent) {
      sparseRows.push({ rowIndex, cells: cellMap });
    }
  }

  const colCount = maxColUsed >= 0 ? maxColUsed + 1 : 0;
  if (colCount === 0 || sparseRows.length === 0) {
    return { name, colCount: 0, rows: [], totalRows, formulaCount, warningCount };
  }

  // Track active rowSpans across actually emitted rows so vertical merges don't misalign
  const rowIndexToPos = new Map<number, number>();
  sparseRows.forEach((r, pos) => rowIndexToPos.set(r.rowIndex, pos));

  const rows: XlsxRow[] = sparseRows.map((r, pos) => {
    const rowCells: XlsxCell[] = [];
    for (let c = 0; c < colCount; c++) {
      const existing = r.cells.get(c);
      const mergeKey = `${r.rowIndex}:${c}`;
      const span = mergeTopLeft.get(mergeKey);
      let adjustedRowSpan: number | undefined;
      if (span && span.rowSpan > 1) {
        let count = 1;
        for (let rr = r.rowIndex + 1; rr < r.rowIndex + span.rowSpan; rr++) {
          if (rowIndexToPos.has(rr)) count++;
        }
        if (count > 1) adjustedRowSpan = count;
      }
      if (existing) {
        rowCells.push({
          ...existing,
          rowSpan: adjustedRowSpan,
        });
      } else if (mergedCovered.has(mergeKey)) {
        rowCells.push({ text: "", hiddenByMerge: true });
      } else {
        rowCells.push({ text: "" });
      }
      void pos;
    }
    return {
      rowNumber: r.rowIndex + 1,
      cells: rowCells,
    };
  });

  return {
    name,
    colCount,
    rows,
    totalRows,
    formulaCount,
    warningCount,
  };
}

export async function parseXlsxWorkbook(input: Blob | ArrayBuffer | Uint8Array): Promise<XlsxWorkbook> {
  let bytes: Uint8Array;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    if (input.size > MAX_ARCHIVE_BYTES) {
      throw new Error("Workbook is larger than 35 MB; download to open in Excel");
    }
    bytes = new Uint8Array(await input.arrayBuffer());
  }
  if (bytes.byteLength > MAX_ARCHIVE_BYTES) {
    throw new Error("Workbook is larger than 35 MB; download to open in Excel");
  }

  const entries = readZipDirectory(bytes);
  const wbEntry = entries.get("xl/workbook.xml");
  if (!wbEntry) {
    throw new Error("Not a valid .xlsx workbook (missing xl/workbook.xml)");
  }

  const budget = { used: 0 };
  const wbXml = await extractEntryText(bytes, wbEntry, budget);
  const relsEntry = entries.get("xl/_rels/workbook.xml.rels");
  const relsXml = relsEntry ? await extractEntryText(bytes, relsEntry, budget) : null;
  const ssEntry = entries.get("xl/sharedStrings.xml");
  const sharedStrings = ssEntry ? parseSharedStrings(await extractEntryText(bytes, ssEntry, budget)) : [];
  const stylesEntry = entries.get("xl/styles.xml");
  const styles = parseStyles(stylesEntry ? await extractEntryText(bytes, stylesEntry, budget) : null);

  const relMap = new Map<string, string>();
  if (relsXml) {
    const relDoc = parseXml(relsXml);
    for (const rel of descendantsByLocal(relDoc, "Relationship")) {
      const id = rel.getAttribute("Id");
      const target = rel.getAttribute("Target");
      if (id && target) relMap.set(id, resolveZipTarget(target));
    }
  }

  const wbDoc = parseXml(wbXml);
  const sheetEls = descendantsByLocal(wbDoc, "sheet");
  if (sheetEls.length === 0) {
    return { sheets: [] };
  }

  const visibleSheetEls = sheetEls.filter((el) => {
    const state = el.getAttribute("state");
    return state !== "hidden" && state !== "veryHidden";
  });
  const chosenEls = visibleSheetEls.length > 0 ? visibleSheetEls : sheetEls;

  const sheets: XlsxSheet[] = [];
  for (let i = 0; i < chosenEls.length; i++) {
    const el = chosenEls[i];
    if (!el) continue;
    const name = el.getAttribute("name") || `Sheet ${i + 1}`;
    const rid = attrByLocal(el, "id");
    const targetPath = (rid ? relMap.get(rid) : null) ?? `xl/worksheets/sheet${i + 1}.xml`;
    const sheetEntry = entries.get(targetPath);
    if (!sheetEntry) continue;
    const sheetXml = await extractEntryText(bytes, sheetEntry, budget);
    sheets.push(parseWorksheet(name, sheetXml, sharedStrings, styles));
  }

  return { sheets };
}
