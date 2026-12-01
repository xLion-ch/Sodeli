import "@mantine/core/styles.css";
import "@mantine/dates/styles.css";
import "dayjs/locale/de";
import "dayjs/locale/fr";
import "dayjs/locale/it";

import { MantineProvider } from "@mantine/core";
import { DatesProvider } from "@mantine/dates";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LogoutModal } from "./components/LogoutModal";
import { desktop } from "./desktop";
import { language } from "./i18n";
import { installed, preventZoom } from "./installed";
import { router } from "./router";
import { StatusBarBackdrop } from "./components/StatusBarBackdrop";
import { theme } from "./theme";

document.documentElement.lang = language;

// On the web, a service worker keeps the page, so that it opens without the server (public/sw.js). The desktop app
// ships the page, and development serves it fresh.
if (!desktop && import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

if (installed) preventZoom();

// The desktop app's menu sends the page to its paths, such as Settings….
desktop?.onNavigate((path) => void router.navigate({ to: path }));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <DatesProvider settings={{ locale: language, firstDayOfWeek: 1 }}>
        <RouterProvider router={router} />
        <LogoutModal />
        <StatusBarBackdrop />
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
);
