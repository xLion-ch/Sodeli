import "@blocknote/core/style.css";
import "@blocknote/mantine/style.css";
import "./look.css";

import { de, en, fr, it } from "@blocknote/core/locales";
import { darkDefaultTheme, lightDefaultTheme, type Theme } from "@blocknote/mantine";
import { language } from "../i18n";
import { theme as mantineTheme } from "../theme";

/** BlockNote's texts in the app's language. */
export const DICTIONARY = { en, de, fr, it }[language];

/** BlockNote's themes in the app's font and colours, so that a page reads as one with its title. */
export const THEMES: { light: Theme; dark: Theme } = {
  light: themed(lightDefaultTheme),
  dark: themed(darkDefaultTheme),
};

function themed(theme: Theme): Theme {
  return {
    ...theme,
    fontFamily: mantineTheme.fontFamily!,
    colors: {
      ...theme.colors,
      editor: { text: "var(--mantine-color-text)", background: "var(--mantine-color-body)" },
    },
  };
}
