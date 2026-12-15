import { Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { api } from "../api/client";
import { getSession, setSession, useSession } from "../auth/session";
import { RememberLanguage } from "../components/RememberLanguage";
import { Shell } from "../components/Shell";
import { StoreProvider } from "../store/StoreProvider";

/**
 * Around every screen that needs a login: the account's local store, and the shell. Refreshes the user once as the app opens, and leaves for /login as soon as
 * the device is logged out, here or by its token being revoked.
 */
export function LoggedIn() {
  const session = useSession();
  const navigate = useNavigate();

  useEffect(() => {
    if (!session) void navigate({ to: "/login" });
  }, [session, navigate]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .me(controller.signal)
      .then(({ user }) => {
        const current = getSession();
        if (current) setSession({ ...current, user });
      })
      // Offline, the stored user stands. A revoked token logs out in the API client.
      .catch(() => {});
    return () => controller.abort();
  }, []);

  return session ? (
    <StoreProvider key={session.user.id} userId={session.user.id}>
      <RememberLanguage />
      <Shell session={session}>
        <Outlet />
      </Shell>
    </StoreProvider>
  ) : null;
}
