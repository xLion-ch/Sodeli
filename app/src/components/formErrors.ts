import { ApiError, OfflineError } from "../api/client";
import { t } from "../i18n";

/**
 * What went wrong with a submitted form, for the form to show: an error on one field, or on the whole form. Codes a
 * screen knows itself it handles before calling this.
 */
export function formError(error: unknown): { field: string; message: string } | { message: string } {
  if (error instanceof OfflineError) return { message: t("form.offline") };
  if (error instanceof ApiError && error.code === "invalid" && error.field) {
    return { field: error.field, message: t("form.invalid") };
  }
  if (error instanceof ApiError && error.status === 429) return { message: t("form.tooManyAttempts") };
  return { message: t("form.failed") };
}
