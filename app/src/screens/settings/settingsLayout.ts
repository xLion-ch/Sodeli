import { createContext } from "react";

/**
 * How the settings show their sections: all of them one after another, or on a phone, a list of them, each opening as
 * a screen of its own (Settings).
 */
export type SettingsLayout =
  { kind: "all" } | { kind: "list"; open: (id: string) => void } | { kind: "one"; id: string; back: () => void };

export const SettingsLayoutContext = createContext<SettingsLayout>({ kind: "all" });
