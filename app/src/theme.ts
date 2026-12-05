import { createTheme, Drawer, Modal } from "@mantine/core";
import { DatePicker, DatePickerInput } from "@mantine/dates";
import { IconChevronLeft } from "@tabler/icons-react";
import { createElement } from "react";
import "./dates.css";
import "./phone.css";
import { phone } from "./installed";
import { plusSafeArea } from "./safeArea";

/**
 * A phone's dialogs fill the screen, as its apps' do, with the button that closes them where the system puts back: at
 * the left of the heading, an arrow. They keep out of the status bar and the Home indicator themselves.
 */
const phoneModal = Modal.extend({
  defaultProps: { fullScreen: true, closeButtonProps: { icon: createElement(IconChevronLeft, { size: 22 }) } },
  styles: {
    header: {
      paddingTop: plusSafeArea("var(--mantine-spacing-sm)", "top"),
      paddingBottom: "var(--mantine-spacing-sm)",
      paddingLeft: plusSafeArea("var(--mantine-spacing-xs)", "left"),
      paddingRight: plusSafeArea("var(--mantine-spacing-md)", "right"),
      justifyContent: "flex-start",
      gap: "var(--mantine-spacing-xs)",
    },
    close: { order: -1, marginInlineStart: 0 },
    body: {
      paddingLeft: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "left"),
      paddingRight: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "right"),
      paddingBottom: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "bottom"),
    },
  },
});

// The system font, as on the desktop: nothing is loaded from elsewhere.
export const theme = createTheme({
  primaryColor: "teal",
  fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  defaultRadius: "md",
  // Dialogs keep out of the iPhone's status bar and Home indicator in the web app on the Home Screen (safeArea.ts).
  components: {
    // Date pickers show today in grey and the day picked in red (dates.css). Their days are styled by the picker's name.
    DatePicker: DatePicker.extend({ classNames: { day: "sodeli-day" } }),
    DatePickerInput: DatePickerInput.extend({ classNames: { day: "sodeli-day" } }),
    Modal: phone ? phoneModal : Modal.extend({ defaultProps: { yOffset: plusSafeArea("5dvh", "top") } }),
    Drawer: Drawer.extend({
      styles: {
        header: { paddingTop: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "top") },
        body: { paddingBottom: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "bottom") },
      },
    }),
  },
});
