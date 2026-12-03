/**
 * Images in the text (the editor's InlineImage): inline content of type "inlineImage", whose props name the file, as
 * an image block's do (`sodeli-file:<id>`), its name, and the width it's shown at, in pixels (0 for its own, up to
 * the column's). A block's content holds them, a table's in its cells.
 */
export const INLINE_IMAGE = "inlineImage";

export interface InlineImage {
  url: string;
  name: string;
  /** In CSS pixels; 0 for the image's own size, up to the column's width. */
  width: number;
}

/** The inline images in a block's content, a table's cells included, in order. */
export function inlineImagesIn(content: unknown): InlineImage[] {
  const found: InlineImage[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    const node = value as { type?: unknown; props?: unknown; content?: unknown; rows?: unknown; cells?: unknown };
    if (node.type === INLINE_IMAGE) {
      const image = inlineImageOf(node.props);
      if (image) found.push(image);
      return;
    }
    walk(node.content);
    walk(node.rows);
    walk(node.cells);
  };
  walk(content);
  return found;
}

/** An inline image's props, checked; null without a file. */
export function inlineImageOf(props: unknown): InlineImage | null {
  const { url, name, width } = (typeof props === "object" && props !== null ? props : {}) as Record<string, unknown>;
  if (typeof url !== "string" || url === "") return null;
  return {
    url,
    name: typeof name === "string" ? name : "",
    width: typeof width === "number" && Number.isFinite(width) && width > 0 ? width : 0,
  };
}
