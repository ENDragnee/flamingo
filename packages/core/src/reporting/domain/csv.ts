import type { ReportKey } from "@waldo/contracts";
import { offsetMs, type DateRange } from "./dates";

/**
 * CSV exports (EPIC-07/D14): RFC 4180 rows, CRLF, for a spreadsheet. Text
 * that a spreadsheet would run as a formula gets a leading `'`; values the
 * code writes (money, counts, dates) are written as they are. The API adds
 * the byte-order mark and the file name.
 */

const CODE_WRITTEN = Symbol("csv.codeWritten");

/** A value the code wrote, never escaped as a formula: an amount such as "-12.50". */
export interface CsvValue {
  readonly [CODE_WRITTEN]: true;
  readonly text: string;
}

/** A cell: text (escaped), a number, a code-written value, or empty. */
export type CsvCell = string | number | CsvValue | null | undefined;

const written = (text: string): CsvValue => ({ [CODE_WRITTEN]: true, text });
const isWritten = (cell: CsvCell): cell is CsvValue =>
  typeof cell === "object" && cell !== null && CODE_WRITTEN in cell;

/** ETB with a dot and two decimals and no thousands separator: 123450 santim is "1234.50". */
export function money(santim: number): CsvValue {
  const sign = santim < 0 ? "-" : "";
  const abs = Math.abs(santim);
  return written(`${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`);
}

/** An instant as ISO 8601 in the venue's zone: "2026-12-14T01:05:00+03:00". */
export function instant(at: Date, timeZone: string): CsvValue {
  const offset = offsetMs(at, timeZone);
  const local = new Date(at.getTime() + offset).toISOString().slice(0, 19);
  const minutes = Math.abs(offset) / 60_000;
  const sign = offset < 0 ? "-" : "+";
  const hh = String(Math.floor(minutes / 60)).padStart(2, "0");
  const mm = String(minutes % 60).padStart(2, "0");
  return written(`${local}${sign}${hh}:${mm}`);
}

/** A local date, "YYYY-MM-DD", or any other value the code wrote. */
export function plain(text: string): CsvValue {
  return written(text);
}

/** Starts a spreadsheet would read as a formula (D14). */
const FORMULA_START = /^[=+\-@\t\r]/;

function cellText(cell: CsvCell): string {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "number") return String(cell);
  if (isWritten(cell)) return cell.text;
  return FORMULA_START.test(cell) ? `'${cell}` : cell;
}

function quoted(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The header and rows as CSV text, CRLF after every row, without a byte-order mark. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  return [header, ...rows]
    .map((row) => row.map((cell) => quoted(cellText(cell))).join(",") + "\r\n")
    .join("");
}

/** `flamingo-revenue-2026-12-01-to-2026-12-07.csv` (D14). */
export function exportFilename(report: ReportKey, range: DateRange): string {
  return `flamingo-${report}-${range.from}-to-${range.to}.csv`;
}
