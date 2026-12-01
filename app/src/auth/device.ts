import { desktop } from "../desktop";

/**
 * The name a new device gets on the server, such as "Firefox · macOS" or "Sodeli · Windows", in no language, so its user can tell
 * their devices apart in the list.
 */
export function deviceName(userAgent: string, desktopPlatform?: string): string {
  const system = desktopPlatform ? desktopSystem(desktopPlatform) : browserSystem(userAgent);
  const app = desktopPlatform ? "Sodeli" : browser(userAgent);
  return system ? `${app} · ${system}` : app;
}

function browser(userAgent: string): string {
  if (/Edg\//.test(userAgent)) return "Edge";
  if (/Firefox\//.test(userAgent)) return "Firefox";
  if (/OPR\//.test(userAgent)) return "Opera";
  if (/Chrome\//.test(userAgent)) return "Chrome";
  if (/Safari\//.test(userAgent)) return "Safari";
  return "Browser";
}

function browserSystem(userAgent: string): string | null {
  if (/iPhone|iPad/.test(userAgent)) return "iOS";
  if (/Android/.test(userAgent)) return "Android";
  if (/Mac OS X|Macintosh/.test(userAgent)) return "macOS";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/CrOS/.test(userAgent)) return "ChromeOS";
  if (/Linux/.test(userAgent)) return "Linux";
  return null;
}

function desktopSystem(platform: string): string | null {
  return { darwin: "macOS", win32: "Windows", linux: "Linux" }[platform] ?? null;
}

/** This device's name. The desktop app's preload names its platform. */
export function thisDeviceName(): string {
  return deviceName(navigator.userAgent, desktop?.platform);
}
