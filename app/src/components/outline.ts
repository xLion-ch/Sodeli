import { useDisclosure, useLocalStorage } from "@mantine/hooks";
import { useEffect, useState } from "react";
import { TOC_DEPTH, TOC_MAX_DEPTH } from "../editor/toc";

/** The outline's panel, when it's open beside the page. */
export const PANEL_WIDTH = 260;

/** The room the page leaves at its right for the outline while it's kept open. */
export const OUTLINE_ROOM = PANEL_WIDTH + 24;

/** The outline's choices on this device: whether it stays open beside the page, and how many layers it lists. */
interface OutlineChoices {
  pinned: boolean;
  depth: number;
}

function readChoices(value: unknown): OutlineChoices {
  const stored = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const depth = Number(stored.depth);
  return {
    pinned: stored.pinned === true,
    depth: Number.isInteger(depth) && depth >= 1 && depth <= TOC_MAX_DEPTH ? depth : TOC_DEPTH,
  };
}

export interface Outline extends OutlineChoices {
  setPinned: (pinned: boolean) => void;
  setDepth: (depth: number) => void;
  /** Where the outline has no room beside the page, it opens as a drawer, over it. */
  drawer: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  /** The page's button and Mod+Shift+O: the drawer where there's no room, else keeping it open or not. */
  toggle: () => void;
}

/** A page's outline (PageOutline): its choices, kept on the device for every page, and its drawer. */
export function useOutline(wide: boolean): Outline {
  const [stored, setStored] = useLocalStorage<unknown>({ key: "sodeli.outline", defaultValue: {} });
  const choices = readChoices(stored);
  const [drawer, { toggle: toggleDrawer, open: openDrawer, close: closeDrawer }] = useDisclosure();
  const setPinned = (pinned: boolean) => setStored({ ...choices, pinned });
  return {
    ...choices,
    setPinned,
    setDepth: (depth) => setStored({ ...choices, depth }),
    drawer: drawer && !wide,
    openDrawer,
    closeDrawer,
    toggle: () => (wide ? setPinned(!choices.pinned) : toggleDrawer()),
  };
}

/** The bottom of the app's header, which the page scrolls under: where a heading scrolled to shows. */
export function headerBottom(): number {
  return document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
}

/** A heading of the page shown, by its block's id. */
export function headingElement(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-editor-frame] [data-id="${CSS.escape(id)}"]`);
}

/** Scrolls the page to a heading, just below the header. */
export function scrollToHeading(id: string): void {
  const element = headingElement(id);
  if (!element) return;
  const top = element.getBoundingClientRect().top + window.scrollY - headerBottom() - 16;
  window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

/**
 * The heading the reader is at: the last of `ids` whose top has scrolled past a little below the header, or, once
 * the page is scrolled to its end, the last one in sight; null above the first.
 */
export function useCurrentHeading(ids: readonly string[]): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  const key = ids.join(",");
  useEffect(() => {
    const list = key === "" ? [] : key.split(",");
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = headerBottom() + 80;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      let found: string | null = null;
      for (const id of list) {
        const top = headingElement(id)?.getBoundingClientRect().top;
        if (top === undefined) continue;
        if (top <= line || (atEnd && top < window.innerHeight)) found = id;
        else if (!atEnd) break;
      }
      setCurrent(found);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [key]);
  return current;
}
