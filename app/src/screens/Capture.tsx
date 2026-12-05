import { Center, Loader } from "@mantine/core";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { PagePicker } from "../components/PagePicker";
import { t } from "../i18n";
import { createPage } from "../store/pages";
import { createSharedPage } from "../store/shared";
import { useCurrentSpace } from "../store/useCurrentSpace";
import { canEdit } from "../store/useSpaceRole";
import { useStore } from "../store/useStore";

/**
 * "/new", the web app's shortcut New page (manifest.webmanifest): a page at the top of the space last chosen, or of
 * the first the account may change, which opens in its place. Home where there's none.
 */
export function NewPageScreen() {
  const store = useStore();
  const navigate = useNavigate();
  const { spaces, current } = useCurrentSpace();
  const started = useRef(false);
  useEffect(() => {
    // None yet before the first sync: every account has its personal space, which comes with it.
    if (!spaces || spaces.length === 0 || started.current) return;
    started.current = true;
    const space = current && canEdit(current.role) ? current : spaces.find((candidate) => canEdit(candidate.role));
    if (!space) {
      void navigate({ to: "/", replace: true });
      return;
    }
    void createPage(store, space.id, null).then((page) =>
      navigate({ to: "/spaces/$space/pages/$page", params: { space: space.id, page }, replace: true }),
    );
  }, [store, navigate, spaces, current]);
  return (
    <Center py="xl">
      <Loader size="sm" />
    </Center>
  );
}

/**
 * "/share": what another app shared into the installed web app (the manifest's share target, which the service worker
 * turns from a POST into this address). The page picker asks where its page goes, in any space the account may
 * change; the page then opens. Closing the picker makes none and goes home.
 */
export function ShareScreen() {
  const store = useStore();
  const navigate = useNavigate();
  const shared = useSearch({ from: "/logged-in/share" });
  const { spaces } = useCurrentSpace();
  const editable = (spaces ?? []).filter((space) => canEdit(space.role)).map((space) => space.id);
  return (
    <PagePicker
      opened={(spaces?.length ?? 0) > 0}
      title={t("share.where")}
      spaces={editable}
      onPick={({ space, parent }) =>
        void createSharedPage(store, space, parent, shared).then((page) =>
          navigate({ to: "/spaces/$space/pages/$page", params: { space, page }, replace: true }),
        )
      }
      onClose={() => void navigate({ to: "/", replace: true })}
    />
  );
}
