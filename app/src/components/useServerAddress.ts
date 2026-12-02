import { useEffect, useState } from "react";
import { desktop } from "../desktop";

/**
 * The server's address, as people type it elsewhere (a calendar app, a browser): the page's origin on the web, the
 * server the desktop app was set up with there. Null while the desktop app is asked, "" if it has none.
 */
export function useServerAddress(): string | null {
  const [address, setAddress] = useState<string | null>(desktop ? null : window.location.origin);
  useEffect(() => {
    let current = true;
    if (desktop) void desktop.server.get().then((server) => current && setAddress(server.url ?? ""));
    return () => {
      current = false;
    };
  }, []);
  return address;
}
