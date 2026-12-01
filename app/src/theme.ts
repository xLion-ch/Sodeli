import { createTheme, Drawer, Modal } from "@mantine/core";
import { DatePicker, DatePickerInput } from "@mantine/dates";
import "./dates.css";
import { plusSafeArea } from "./safeArea";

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
    Modal: Modal.extend({ defaultProps: { yOffset: plusSafeArea("5dvh", "top") } }),
    Drawer: Drawer.extend({
      styles: {
        header: { paddingTop: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "top") },
        body: { paddingBottom: plusSafeArea("var(--mb-padding, var(--mantine-spacing-md))", "bottom") },
      },
    }),
  },
});
