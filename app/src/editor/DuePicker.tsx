import { Button, Popover, Stack, Switch } from "@mantine/core";
import { DatePicker, TimeInput } from "@mantine/dates";
import { useState } from "react";
import { compose, dayOf, dayString, timeOf } from "../database/dates";
import { t } from "../i18n";
import { DUE } from "../store/due";
import type { DueChip } from "./dueDates";

/** A due date's picker, below its chip: the day, a time if wanted, or no date at all. */
export function DuePicker({
  chip,
  onSet,
  onClose,
}: {
  chip: DueChip;
  onSet: (date: string | null) => void;
  onClose: () => void;
}) {
  const [date, setDate] = useState(DUE.test(chip.date) ? chip.date : dayString(new Date()));
  const day = dayOf(date);
  const time = timeOf(date);
  const set = (next: string) => {
    setDate(next);
    onSet(next);
  };
  const rect = chip.anchor.getBoundingClientRect();
  return (
    <Popover opened onChange={(opened) => !opened && onClose()} position="bottom-start" shadow="md" trapFocus>
      <Popover.Target>
        <div
          style={{
            position: "fixed",
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            pointerEvents: "none",
          }}
        />
      </Popover.Target>
      <Popover.Dropdown data-due-picker>
        <Stack gap="xs">
          <DatePicker value={day} onChange={(picked) => picked && set(compose(picked, time))} />
          <Switch
            size="xs"
            label={t("database.includeTime")}
            checked={time !== null}
            onChange={(event) => set(compose(day, event.currentTarget.checked ? "09:00" : null))}
          />
          {time !== null && (
            <TimeInput
              size="xs"
              aria-label={t("due.time")}
              value={time}
              onChange={(event) => event.currentTarget.value && set(compose(day, event.currentTarget.value))}
            />
          )}
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            onClick={() => {
              onSet(null);
              onClose();
            }}
          >
            {t("due.remove")}
          </Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
