"use client";

import { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { useLocale } from "next-intl";

import { Button } from "@/components/ui";
import {
  excelColLabel,
  type XlsxCell,
  type XlsxWorkbook,
} from "@/lib/xlsx-preview";
import { cn } from "@/lib/utils";

const PAGE_STEP = 500;

interface XlsxWorkbookViewProps {
  readonly workbook: XlsxWorkbook;
  readonly bare?: boolean;
}

export function XlsxWorkbookView({ workbook, bare = false }: XlsxWorkbookViewProps) {
  const locale = useLocale();
  const isRu = locale.toLowerCase().startsWith("ru");
  const [sheetIndex, setSheetIndex] = useState(0);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_STEP);

  const sheets = workbook.sheets;
  const activeSheet = sheets[sheetIndex] ?? sheets[0];

  const normalizedQuery = query.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    if (!activeSheet) return [];
    if (!normalizedQuery) return activeSheet.rows;
    return activeSheet.rows.filter((row, idx) => {
      if (idx === 0) return true;
      return row.cells.some(
        (cell) =>
          cell.text.toLowerCase().includes(normalizedQuery) ||
          (cell.formula?.toLowerCase().includes(normalizedQuery) ?? false),
      );
    });
  }, [activeSheet, normalizedQuery]);

  if (!activeSheet || sheets.length === 0) {
    return (
      <div className="text-muted-foreground flex h-full min-h-48 items-center justify-center p-6 text-sm">
        {isRu ? "Книга Excel пуста." : "This workbook is empty."}
      </div>
    );
  }

  const visibleRows = filteredRows.slice(0, limit);
  const colIndices = Array.from({ length: activeSheet.colCount }, (_, i) => i);
  const isFiltered = normalizedQuery.length > 0;

  function selectSheet(idx: number) {
    setSheetIndex(idx);
    setLimit(PAGE_STEP);
  }

  return (
    <div
      data-testid="xlsx-workbook-view"
      className={cn(
        "flex h-full min-h-[calc(100vh-16rem)] flex-col overflow-hidden",
        bare ? "bg-background" : "bg-background rounded-md border",
      )}
    >
      {/* Top toolbar: sheet tabs + stats + search */}
      <div className="bg-muted/40 border-border flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div
          role="tablist"
          aria-label={isRu ? "Листы книги Excel" : "Workbook sheets"}
          className="flex max-w-full items-center gap-1 overflow-x-auto py-0.5"
        >
          {sheets.map((sheet, idx) => {
            const active = idx === (sheets[sheetIndex] ? sheetIndex : 0);
            return (
              <button
                key={`${sheet.name}-${idx}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectSheet(idx)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  active
                    ? "bg-background text-foreground ring-border shadow-xs ring-1"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <span className="max-w-48 truncate">{sheet.name}</span>
                <span className="text-muted-foreground text-[11px] tabular-nums">
                  {sheet.rows.length}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="text-muted-foreground hidden items-center gap-2 text-[11px] tabular-nums sm:flex">
            <span>
              {isRu ? `Строк: ${activeSheet.rows.length}` : `Rows: ${activeSheet.rows.length}`}
            </span>
            {activeSheet.formulaCount > 0 && (
              <span>
                {isRu
                  ? `Формул: ${activeSheet.formulaCount}`
                  : `Formulas: ${activeSheet.formulaCount}`}
              </span>
            )}
            {activeSheet.warningCount > 0 && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">
                {isRu
                  ? `Жёлтых ячеек: ${activeSheet.warningCount}`
                  : `Highlighted: ${activeSheet.warningCount}`}
              </span>
            )}
          </div>

          <div className="relative">
            <Search
              aria-hidden
              className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_STEP);
              }}
              placeholder={isRu ? "Поиск по листу..." : "Filter rows..."}
              aria-label={isRu ? "Поиск по листу" : "Filter rows"}
              className="bg-background border-border focus:ring-ring h-7 w-40 rounded-md border pr-7 pl-8 text-xs focus:ring-1 focus:outline-none sm:w-52"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={isRu ? "Очистить поиск" : "Clear filter"}
                className="text-muted-foreground hover:text-foreground absolute top-1/2 right-1.5 -translate-y-1/2 p-0.5"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Grid area */}
      {activeSheet.colCount === 0 || visibleRows.length === 0 ? (
        <div className="text-muted-foreground flex flex-1 items-center justify-center p-8 text-xs">
          {isFiltered
            ? isRu
              ? "На этом листе совпадений не найдено."
              : "No matching rows on this sheet."
            : isRu
              ? "Лист не содержит заполненных ячеек."
              : "This sheet has no populated cells."}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="min-w-full border-collapse text-xs">
            <thead className="bg-muted sticky top-0 z-10">
              <tr>
                <th
                  scope="col"
                  className="bg-muted text-muted-foreground border-border sticky left-0 z-20 w-11 border-r border-b px-2 py-1 text-right font-mono text-[11px] font-normal select-none"
                >
                  #
                </th>
                {colIndices.map((c) => (
                  <th
                    key={c}
                    scope="col"
                    className="text-muted-foreground border-border border-r border-b px-2.5 py-1 text-center font-mono text-[11px] font-medium select-none"
                  >
                    {excelColLabel(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <tr key={row.rowNumber} className="hover:bg-accent/30">
                  <td
                    aria-hidden
                    className="bg-muted/60 text-muted-foreground border-border sticky left-0 z-[5] border-r border-b px-2 py-1.5 text-right font-mono text-[11px] tabular-nums select-none"
                  >
                    {row.rowNumber}
                  </td>
                  {row.cells.map((cell, cIdx) => {
                    if (!isFiltered && cell.hiddenByMerge) return null;
                    return (
                      <SpreadsheetCell
                        key={cIdx}
                        cell={cell}
                        ignoreSpans={isFiltered}
                      />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Footer when truncated */}
      {(filteredRows.length > limit || activeSheet.totalRows > activeSheet.rows.length) && (
        <div className="bg-muted/30 border-border flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-xs">
          <span className="text-muted-foreground">
            {isRu
              ? `Показано ${visibleRows.length} из ${filteredRows.length} строк`
              : `Showing ${visibleRows.length} of ${filteredRows.length} rows`}
          </span>
          {filteredRows.length > limit && (
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-2.5 text-xs"
              onClick={() => setLimit((prev) => prev + PAGE_STEP)}
            >
              {isRu ? `Показать ещё ${PAGE_STEP}` : `Show ${PAGE_STEP} more`}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function SpreadsheetCell({
  cell,
  ignoreSpans,
}: {
  readonly cell: XlsxCell;
  readonly ignoreSpans: boolean;
}) {
  const tone = cell.tone ?? "default";
  const colSpan = !ignoreSpans && cell.colSpan && cell.colSpan > 1 ? cell.colSpan : undefined;
  const rowSpan = !ignoreSpans && cell.rowSpan && cell.rowSpan > 1 ? cell.rowSpan : undefined;

  return (
    <td
      colSpan={colSpan}
      rowSpan={rowSpan}
      title={cell.formula ? `=${cell.formula}` : undefined}
      className={cn(
        "border-border max-w-md min-w-[4.5rem] border-r border-b px-2.5 py-1.5 align-top break-words whitespace-pre-wrap",
        cell.align === "right" && "text-right tabular-nums whitespace-nowrap",
        cell.align === "center" && "text-center",
        cell.bold && "font-semibold",
        cell.inputBlue && tone === "default" && "text-sky-800 dark:text-sky-300",
        tone === "header" && "bg-slate-800 font-semibold text-white dark:bg-slate-900",
        tone === "warning" &&
          "bg-amber-100/90 text-amber-950 dark:bg-amber-500/20 dark:text-amber-100",
        tone === "muted" && "bg-muted/60 text-muted-foreground",
        tone === "error" && "bg-destructive/15 text-destructive font-semibold",
      )}
    >
      {cell.text}
    </td>
  );
}
