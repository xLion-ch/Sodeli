import { language } from ".";

const UNITS: [string, number][] = [
  ["gigabyte", 1024 ** 3],
  ["megabyte", 1024 ** 2],
  ["kilobyte", 1024],
];

/** A file's size, such as "50 MB" or "1.5 GB", in the page's language, by 1024s, as the server's config.php counts. */
export function formatSize(bytes: number, locale: string = language): string {
  for (const [unit, size] of UNITS) {
    if (bytes >= size) {
      return new Intl.NumberFormat(locale, { style: "unit", unit, maximumFractionDigits: 1 }).format(bytes / size);
    }
  }
  return new Intl.NumberFormat(locale, { style: "unit", unit: "byte", unitDisplay: "long" }).format(bytes);
}
