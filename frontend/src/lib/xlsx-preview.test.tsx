import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { FileContent } from "@/components/files/file-content";
import { XlsxWorkbookView } from "@/components/files/xlsx-workbook-view";
import type { FileAccess } from "@/lib/file-access";
import { excelColLabel, isPreviewableXlsxName, parseXlsxWorkbook } from "@/lib/xlsx-preview";

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: Record<string, string>, compress = true): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;
  const names = Object.keys(files);

  for (const name of names) {
    const nameBytes = enc.encode(name);
    const rawBytes = enc.encode(files[name] ?? "");
    const crc = crc32(rawBytes);
    const compBytes = compress ? new Uint8Array(deflateRawSync(rawBytes)) : rawBytes;
    const method = compress ? 8 : 0;

    const loc = new Uint8Array(30 + nameBytes.length + compBytes.length);
    const lv = new DataView(loc.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, compBytes.length, true);
    lv.setUint32(22, rawBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    loc.set(nameBytes, 30);
    loc.set(compBytes, 30 + nameBytes.length);
    localParts.push(loc);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, compBytes.length, true);
    cv.setUint32(24, rawBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += loc.length;
  }

  const cdSize = cdParts.reduce((acc, p) => acc + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, names.length, true);
  ev.setUint16(10, names.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function sampleVorsXlsx(): Uint8Array {
  return buildZip({
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>
          <sheet name="Для КП" sheetId="1" r:id="rId1"/>
          <sheet name="ВОР ПТО" sheetId="2" r:id="rId2"/>
        </sheets>
      </workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Type="worksheet" Target="/xl/worksheets/sheet2.xml"/>
      </Relationships>`,
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8"?>
      <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">
        <si><t>Раздел</t></si>
        <si><t>Объём</t></si>
        <si><t>Ростверки В25</t></si>
        <si><r><t>Кровля </t></r><r><t>ПВХ</t></r></si>
      </sst>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <numFmts count="1">
          <numFmt numFmtId="164" formatCode="#,##0.00"/>
        </numFmts>
        <fonts count="3">
          <font><sz val="10"/></font>
          <font><b/><color rgb="FFFFFFFF"/></font>
          <font><color rgb="FF003399"/></font>
        </fonts>
        <fills count="4">
          <fill><patternFill patternType="none"/></fill>
          <fill><patternFill patternType="gray125"/></fill>
          <fill><patternFill patternType="solid"><fgColor rgb="FF12465D"/></patternFill></fill>
          <fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/></patternFill></fill>
        </fills>
        <cellXfs count="4">
          <xf numFmtId="0" fontId="0" fillId="0"/>
          <xf numFmtId="0" fontId="1" fillId="2"/>
          <xf numFmtId="164" fontId="2" fillId="0"/>
          <xf numFmtId="0" fontId="0" fillId="3"/>
        </cellXfs>
      </styleSheet>`,
    "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="s" s="1"><v>0</v></c>
            <c r="B1" t="s" s="1"><v>1</v></c>
          </row>
          <row r="2">
            <c r="A2" t="s"><v>2</v></c>
            <c r="B2" s="2"><v>295.6</v></c>
          </row>
          <row r="3">
            <c r="A3" t="s"><v>3</v></c>
            <c r="B3" s="3"/>
          </row>
          <row r="4">
            <c r="A4" t="inlineStr"><is><t>Итого</t></is></c>
            <c r="B4" s="2"><f>SUM(B2:B3)</f><v>295.6</v></c>
          </row>
        </sheetData>
      </worksheet>`,
    "xl/worksheets/sheet2.xml": `<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>Металлоконструкции КМ1-КМ3</t></is></c>
            <c r="B1"><v>801.75</v></c>
          </row>
        </sheetData>
      </worksheet>`,
  });
}

describe("xlsx inline workbook preview", () => {
  it("recognizes .xlsx and .xlsm filenames and formats Excel column letters", () => {
    expect(isPreviewableXlsxName("ВОР_Склад2.xlsx")).toBe(true);
    expect(isPreviewableXlsxName("macro.XLSM")).toBe(true);
    expect(isPreviewableXlsxName("legacy.xls")).toBe(false);
    expect(excelColLabel(0)).toBe("A");
    expect(excelColLabel(25)).toBe("Z");
    expect(excelColLabel(26)).toBe("AA");
  });

  it("parses multi-sheet deflated .xlsx workbooks with formulas, numbers and yellow cells", async () => {
    const wb = await parseXlsxWorkbook(sampleVorsXlsx());
    expect(wb.sheets).toHaveLength(2);
    const kp = wb.sheets[0]!;
    expect(kp.name).toBe("Для КП");
    expect(kp.formulaCount).toBe(1);
    expect(kp.warningCount).toBe(1);
    expect(kp.rows).toHaveLength(4);
    expect(kp.rows[0]!.cells[0]!.tone).toBe("header");
    expect(kp.rows[1]!.cells[0]!.text).toBe("Ростверки В25");
    expect(kp.rows[1]!.cells[1]!.text).toBe("295,60");
    expect(kp.rows[1]!.cells[1]!.inputBlue).toBe(true);
    expect(kp.rows[2]!.cells[1]!.tone).toBe("warning");
    expect(kp.rows[3]!.cells[1]!.formula).toBe("SUM(B2:B3)");
  });

  it("switches sheets and filters rows interactively in XlsxWorkbookView", async () => {
    const wb = await parseXlsxWorkbook(sampleVorsXlsx());
    render(
      <NextIntlClientProvider locale="ru" messages={{}}>
        <XlsxWorkbookView workbook={wb} />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("Ростверки В25")).toBeVisible();
    expect(screen.getByText(/(Жёлтых ячеек|Highlighted): 1/)).toBeVisible();
    expect(screen.getByTitle("=SUM(B2:B3)")).toHaveTextContent("295,60");

    const searchInput = screen.getByRole("searchbox");
    await userEvent.type(searchInput, "Итого");
    expect(screen.queryByText("Ростверки В25")).toBeNull();
    expect(screen.getByText("Итого")).toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: /ВОР ПТО/ }));
    await userEvent.clear(searchInput);
    expect(screen.getByText("Металлоконструкции КМ1-КМ3")).toBeVisible();
  });

  it("renders .xlsx inline inside FileContent when opened from chat cards", async () => {
    const bytes = sampleVorsXlsx();
    const access: FileAccess = {
      textKey: ["t", "xlsx"],
      bytesKey: ["b", "xlsx"],
      readText: () => Promise.reject(new Error("should not call readText")),
      readBytes: () => Promise.resolve(new Blob([new Uint8Array(bytes)])),
      download: () => Promise.resolve(),
    };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <FileContent access={access} kind="spreadsheet" name="ВОР_Склад2.xlsx" />
      </QueryClientProvider>,
    );

    expect(await screen.findByTestId("xlsx-workbook-view")).toBeVisible();
    expect(screen.getByText("Ростверки В25")).toBeVisible();
  });

  it("rejects non-ZIP binaries cleanly so FileContent can fall back to Download", async () => {
    await expect(parseXlsxWorkbook(new TextEncoder().encode("not an xlsx"))).rejects.toThrow();
  });
});
