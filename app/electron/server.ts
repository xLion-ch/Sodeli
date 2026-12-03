import { ipcMain, net, type IpcMainInvokeEvent } from "electron";
import { isSafeServerUrl, parseServerUrl } from "./server-url.js";
import { configuredServerUrl, saveServerUrl, suggestedServerUrl } from "./settings.js";

export type SetServerResult =
  { ok: true; url: string } | { ok: false; error: "invalid" | "insecure" | "unreachable" | "not-sodeli" };

/**
 * The page asks and sets which server the app uses, through window.sodeli.server (preload.cts). Only the app's own
 * page may ask, and a server is kept only once its /api/health answers as Sodeli's, and only by HTTPS unless it's
 * on this computer or the local network (isSafeServerUrl()).
 */
export function handleServerIpc(isAppPage: (url: string) => boolean): void {
  const checkSender = (event: IpcMainInvokeEvent) => {
    const url = event.senderFrame?.url;
    if (!url || !isAppPage(url)) throw new Error("Not the app's page");
  };

  ipcMain.handle("sodeli:server-get", (event) => {
    checkSender(event);
    return { url: configuredServerUrl(), suggestion: suggestedServerUrl() };
  });

  ipcMain.handle("sodeli:server-set", async (event, value: unknown): Promise<SetServerResult> => {
    checkSender(event);
    const url = parseServerUrl(value);
    if (!url) return { ok: false, error: "invalid" };
    if (!isSafeServerUrl(url)) return { ok: false, error: "insecure" };
    const error = await checkServer(url);
    if (error) return { ok: false, error };
    saveServerUrl(url);
    return { ok: true, url };
  });
}

async function checkServer(url: string): Promise<"unreachable" | "not-sodeli" | null> {
  let response: Response;
  try {
    response = await net.fetch(`${url}/api/health`, {
      headers: { Accept: "application/json" },
      redirect: "follow",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return "unreachable";
  }
  try {
    const health: unknown = await response.json();
    return response.ok && typeof health === "object" && health !== null && "status" in health && health.status === "ok"
      ? null
      : "not-sodeli";
  } catch {
    return "not-sodeli";
  }
}
