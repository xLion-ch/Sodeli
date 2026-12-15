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
import { PageUpdateNotice } from "./components/PageUpdateNotice";
import { desktop } from "./desktop";
import { language } from "./i18n";
import { installed, markPhone, phone, preventZoom } from "./installed";
import { watchForNewerPage } from "./pageUpdate";
import { router } from "./router";
import { StatusBarBackdrop } from "./components/StatusBarBackdrop";
import { theme } from "./theme";

document.documentElement.lang = language;
void desktop?.setLanguage(language).catch(() => {});

// On the web, a service worker keeps the page, so that it opens at once, also without the server, and tells of a newer
// build (public/sw.js, pageUpdate.ts). The desktop app ships the page, and development serves it fresh.
const serviceWorker = !desktop && import.meta.env.PROD && "serviceWorker" in navigator;
if (serviceWorker) {
  watchForNewerPage();
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

if (installed) preventZoom();
if (phone) markPhone();

// The desktop app's menu sends the page to its paths, such as Settings….
desktop?.onNavigate((path) => void router.navigate({ to: path }));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <DatesProvider settings={{ locale: language, firstDayOfWeek: 1 }}>
        <RouterProvider router={router} />
        <LogoutModal />
        {serviceWorker && <PageUpdateNotice />}
        <StatusBarBackdrop />
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
);
