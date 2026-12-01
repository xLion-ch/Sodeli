/**
 * Rows as CSV (RFC 4180): fields with a comma, a quote or a line break quoted, lines ended by CRLF, and a byte order
 * mark first, so that spreadsheets read it as UTF-8.
 */
export function toCsv(rows: string[][]): string {
  const field = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  return "﻿" + rows.map((row) => row.map(field).join(",")).join("\r\n") + "\r\n";
}
