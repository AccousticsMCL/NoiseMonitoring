import {
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import * as XLSX from "xlsx";

import { triggerDownload } from "./exportDownload";

export type NightLamaxDualAdjustDb = 15 | 30;

export interface NightLamaxTableExportInput {
  /** Ascending order (15 before 30). Empty = measured LAmax column only. */
  adjustSubtractsDb: NightLamaxDualAdjustDb[];
  overallPeak: {
    timestampDisplay: string;
    lamaxDb: string;
    /** One cell per {@link adjustSubtractsDb} entry (same order). */
    lamaxAdjustedDb: string[];
  }[];
  nights: {
    periodTitle: string;
    rows: {
      rank: number;
      timestampDisplay: string;
      lamaxDb: string;
      occurrenceNote: string;
      lamaxAdjustedDb: string[];
    }[];
  }[];
}

/** Safe fragment for download filenames. */
export function slugifyFileBase(name: string): string {
  const s = name.trim().replace(/[/\\?%*:|"<>]/g, "-").replace(/\s+/g, "_");
  return s.slice(0, 80) || "night-lamax";
}

function dualAdjustColumnHeader(subtractDb: NightLamaxDualAdjustDb): string {
  return `LAmax −${subtractDb} (dB)`;
}

function lamaxMeasuredColumnHeader(hasDualAdjust: boolean): string {
  return hasDualAdjust ? "Measured LAmax (dB)" : "LAmax (dB)";
}

function buildAoA(input: NightLamaxTableExportInput): string[][] {
  const subs = input.adjustSubtractsDb;
  const hasAdjust = subs.length > 0;
  const lamaxCol = lamaxMeasuredColumnHeader(hasAdjust);
  const header = [
    "Section / note",
    "#",
    "Timestamp (local)",
    lamaxCol,
    "Occurrence note",
    ...subs.map(dualAdjustColumnHeader),
  ];
  const padLen = header.length - 1;
  const titlePad = Array.from({ length: padLen }, () => "");
  const nightPad = Array.from({ length: padLen }, () => "");

  const rows: string[][] = [];
  rows.push([
    "Night LAmax — overall peak and top 15 per statutory night",
    ...titlePad,
  ]);
  rows.push([...header]);

  input.overallPeak.forEach((r, i) => {
    rows.push([
      i === 0 ? "Overall peak (night)" : "",
      String(i + 1),
      r.timestampDisplay,
      r.lamaxDb,
      ...r.lamaxAdjustedDb,
    ]);
  });

  for (const night of input.nights) {
    rows.push([`Night ${night.periodTitle}`, ...nightPad]);
    for (const row of night.rows) {
      rows.push([
        "",
        String(row.rank),
        row.timestampDisplay,
        row.lamaxDb,
        row.occurrenceNote,
        ...row.lamaxAdjustedDb,
      ]);
    }
  }

  return rows;
}

/** Row data for Excel / combined workbook export. */
export function nightLamaxTableRowsAoa(
  input: NightLamaxTableExportInput,
): string[][] {
  return buildAoA(input);
}

export function downloadNightLamaxExcel(
  input: NightLamaxTableExportInput,
  fileBase: string,
): void {
  const aoa = buildAoA(input);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Night LAmax");
  const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  triggerDownload(
    new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    `${fileBase}-night-lamax-table.xlsx`,
  );
}

function docCell(text: string): TableCell {
  return new TableCell({
    children: [
      new Paragraph({
        children: [new TextRun(text)],
      }),
    ],
  });
}

export async function downloadNightLamaxWord(
  input: NightLamaxTableExportInput,
  fileBase: string,
): Promise<void> {
  const subs = input.adjustSubtractsDb;
  const hasAdjust = subs.length > 0;
  const lamaxCol = lamaxMeasuredColumnHeader(hasAdjust);
  const headerCells = [
    docCell("Section / note"),
    docCell("#"),
    docCell("Timestamp (local)"),
    docCell(lamaxCol),
    docCell("Occurrence note"),
    ...subs.map((s) => docCell(dualAdjustColumnHeader(s))),
  ];

  const tableRows: TableRow[] = [
    new TableRow({
      children: headerCells,
    }),
  ];

  input.overallPeak.forEach((r, i) => {
    tableRows.push(
      new TableRow({
        children: [
          docCell(i === 0 ? "Overall peak (night)" : ""),
          docCell(String(i + 1)),
          docCell(r.timestampDisplay),
          docCell(r.lamaxDb),
          docCell(""),
          ...r.lamaxAdjustedDb.map((c) => docCell(c)),
        ],
      }),
    );
  });

  const nightBannerEmpty = Array.from({ length: headerCells.length - 1 }, () =>
    docCell(""),
  );

  for (const night of input.nights) {
    tableRows.push(
      new TableRow({
        children: [
          docCell(`Night ${night.periodTitle}`),
          ...nightBannerEmpty,
        ],
      }),
    );
    for (const row of night.rows) {
      tableRows.push(
        new TableRow({
          children: [
            docCell(""),
            docCell(String(row.rank)),
            docCell(row.timestampDisplay),
            docCell(row.lamaxDb),
            docCell(row.occurrenceNote),
            ...row.lamaxAdjustedDb.map((c) => docCell(c)),
          ],
        }),
      );
    }
  }

  const dualNote =
    subs.length === 0
      ? ""
      : subs.length === 2
        ? " Columns LAmax −15 dB and LAmax −30 dB appear when those overlays are enabled in the app."
        : subs[0] === 15
          ? " When LAmax −15 dB overlay is enabled, the table includes that column."
          : " When LAmax −30 dB overlay is enabled, the table includes that column.";

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            children: [
              new TextRun({ text: "Night LAmax table", bold: true }),
            ],
          }),
          new Paragraph({
            children: [
              new TextRun(
                `Overall peak (night) and top fifteen LAmax levels per statutory night (23:00–07:00 local; 07:00:00 is daytime). Duplicate levels are noted when the same LAmax appears multiple times in one night.${dualNote}`,
              ),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: tableRows,
          }),
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(
    blob,
    `${fileBase}-night-lamax-table.docx`,
  );
}
