import { Modal } from "@mantine/core";
import { type ReactNode, useCallback, useState } from "react";
import { ApiError } from "../api/client";
import { t } from "../i18n";
import { ConfirmIdentity } from "./ConfirmIdentity";

/** The confirmation was asked for, and whoever is at the device closed the dialog instead. */
export class ConfirmationCancelled extends Error {
  constructor() {
    super("Confirmation cancelled");
  }
}

/**
 * For what the server lets through only with a fresh confirmation (403 "confirm-needed"): `confirmed(work)` runs the
 * work, and where the server asks, asks whoever is at the device, then runs it again. Closing the dialog rejects with
 * ConfirmationCancelled. `dialog` goes into the page.
 */
export function useFreshConfirmation(): {
  confirmed: <T>(work: () => Promise<T>) => Promise<T>;
  dialog: ReactNode;
} {
  const [asking, setAsking] = useState<((confirmed: boolean) => void) | null>(null);

  const confirmed = useCallback(async <T,>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.code === "confirm-needed")) throw caught;
    }
    const answer = await new Promise<boolean>((resolve) => setAsking(() => resolve));
    setAsking(null);
    if (!answer) throw new ConfirmationCancelled();
    return work();
  }, []);

  const dialog = (
    <Modal opened={asking !== null} onClose={() => asking?.(false)} title={t("confirm.title")} centered>
      {asking && (
        <ConfirmIdentity text={t("confirm.text")} submit={t("common.continue")} onConfirmed={() => asking(true)} />
      )}
    </Modal>
  );
  return { confirmed, dialog };
}
