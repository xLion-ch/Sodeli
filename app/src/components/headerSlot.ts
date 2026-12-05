import { createContext } from "react";

/**
 * Where the installed web app on a phone shows a screen's own header, in place of the tabs (Shell): a page's back,
 * title and menu (PageScreen). Null elsewhere.
 */
export const HeaderSlot = createContext<HTMLElement | null>(null);
