import { ActionIcon, Tooltip } from "@mantine/core";
import { IconStar, IconStarFilled } from "@tabler/icons-react";
import { t } from "../i18n";
import { isFavorite, personalSpace, setFavorite } from "../store/favorites";
import { useLocalQuery, useStore } from "../store/useStore";

/** A page's star: in the account's favourites or not. Readers star too: favourites are the account's own. */
export function FavoriteButton({ space, page }: { space: string; page: string }) {
  const store = useStore();
  const state = useLocalQuery(
    async (store) => ({ ready: (await personalSpace(store)) !== null, favorite: await isFavorite(store, space, page) }),
    [space, page],
  );
  if (!state?.ready) return null;
  const label = state.favorite ? t("favorites.remove") : t("favorites.add");
  return (
    <Tooltip label={label} withArrow>
      <ActionIcon
        variant="default"
        aria-label={label}
        aria-pressed={state.favorite}
        onClick={() => void setFavorite(store, space, page, !state.favorite)}
      >
        {state.favorite ? <IconStarFilled size={18} color="var(--mantine-color-yellow-5)" /> : <IconStar size={18} />}
      </ActionIcon>
    </Tooltip>
  );
}
