import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { IconArrowsMaximize } from "@tabler/icons-react";
import { t } from "../i18n";

/** The narrowest an image in the text is made by dragging, in pixels. */
const MIN_WIDTH = 16;

/** An image in the text, and the handle at its corner that sets its width (InlineImage.tsx). */
export function InlineImageView({
  url,
  name,
  width,
  resolve,
  editable,
  onOpen,
  onResize,
}: {
  url: string;
  name: string;
  width: number;
  resolve: (url: string) => Promise<string>;
  editable: boolean;
  /** Opens it in a tab of its own, where the app has tabs. */
  onOpen?: () => void;
  onResize: (width: number) => void;
}) {
  const [source, setSource] = useState("");
  const [dragged, setDragged] = useState<number | null>(null);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    let current = true;
    void resolve(url).then((resolved) => {
      if (current) setSource(resolved);
    });
    return () => {
      current = false;
    };
    // The editor's files resolve a URL once, whichever function asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const shown = dragged ?? (width > 0 ? width : null);

  const startResize = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const element = image.current;
    if (!element) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = element.getBoundingClientRect().width;
    const column = element.closest(".bn-inline-content")?.getBoundingClientRect().width ?? startWidth * 4;
    const widthAt = (x: number) => Math.round(Math.max(MIN_WIDTH, Math.min(column, startWidth + x - startX)));
    let last = startWidth;
    const move = (moved: PointerEvent) => {
      last = widthAt(moved.clientX);
      setDragged(last);
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      setDragged(null);
      if (Math.round(last) !== Math.round(startWidth)) onResize(Math.round(last));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  };

  return (
    <span
      contentEditable={false}
      data-inline-image={url}
      className="sodeli-inline-image"
      style={{
        display: "inline-block",
        position: "relative",
        maxWidth: "100%",
        verticalAlign: "bottom",
        lineHeight: 0,
      }}
    >
      {source ? (
        <img
          ref={image}
          onDoubleClick={onOpen}
          src={source}
          alt={name}
          draggable={false}
          style={{
            width: shown === null ? undefined : `${shown}px`,
            maxWidth: "100%",
            height: "auto",
            borderRadius: "var(--mantine-radius-xs)",
          }}
        />
      ) : (
        <span
          aria-label={name}
          style={{
            display: "inline-block",
            width: shown ?? 24,
            height: 24,
            borderRadius: "var(--mantine-radius-xs)",
            background: "var(--mantine-color-default-hover)",
          }}
        />
      )}
      {onOpen && source && (
        <button
          type="button"
          className="sodeli-inline-image-open"
          aria-label={t("tabs.openInTab")}
          title={t("tabs.openInTab")}
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onOpen();
          }}
          style={{
            position: "absolute",
            top: 2,
            right: 2,
            display: "flex",
            padding: 2,
            border: 0,
            borderRadius: "var(--mantine-radius-xs)",
            background: "rgba(0, 0, 0, 0.55)",
            color: "#fff",
            cursor: "pointer",
            lineHeight: 0,
          }}
        >
          <IconArrowsMaximize size={12} />
        </button>
      )}
      {editable && source && (
        <span
          className="sodeli-inline-image-handle"
          role="slider"
          aria-label={t("editor.inlineImageResize")}
          aria-valuenow={shown === null ? undefined : Math.round(shown)}
          onPointerDown={startResize}
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          style={{
            position: "absolute",
            right: -4,
            bottom: -4,
            width: 10,
            height: 10,
            borderRadius: "50%",
            border: "2px solid var(--mantine-color-body)",
            background: "var(--mantine-primary-color-filled)",
            cursor: "nwse-resize",
            touchAction: "none",
          }}
        />
      )}
    </span>
  );
}
