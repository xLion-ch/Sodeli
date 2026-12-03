import { ActionIcon, Box, Center, Group, Loader, Text, Tooltip } from "@mantine/core";
import {
  IconArrowsMaximize,
  IconDownload,
  IconMaximize,
  IconMinimize,
  IconZoomIn,
  IconZoomOut,
  IconZoomReset,
} from "@tabler/icons-react";
import { useParams } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useFileUrl, useSpaceFiles } from "../components/useFileUrl";
import { t } from "../i18n";
import { fileUrl, localFile } from "../store/files";
import { useLocalQuery } from "../store/useStore";

/** The zoom steps, as the image's own size times these; "fit" fits it into the window. */
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

/**
 * An image of a page on its own, opened in a tab of its own from the page (an image block's toolbar, or an image in
 * the text): on a dark ground, fitted into the window, or zoomed in and out, scrolled when larger. A click on it
 * switches between fitted and its own size; the window's full screen shows it alone. Its file is the space's, from
 * this device or fetched from the server and kept, as the editor's.
 */
export function ImageScreen() {
  const { space, file } = useParams({ from: "/logged-in/spaces/$space/files/$file" });
  const url = fileUrl(file);
  const shown = useFileUrl(space, url);
  const files = useSpaceFiles(space);
  const stored = useLocalQuery((store) => localFile(store, space, file), [space, file]);
  const name = stored?.name ?? "";
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
  const [fitted, setFitted] = useState(1);
  const frame = useRef<HTMLDivElement>(null);
  const [fullScreen, setFullScreen] = useState(false);
  useEffect(() => {
    const changed = () => setFullScreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  // The scale that fits it, as the window's size changes.
  useEffect(() => {
    const element = frame.current;
    if (!element || !natural) return;
    const measure = () =>
      setFitted(Math.min(1, (element.clientWidth - 32) / natural.width, (element.clientHeight - 32) / natural.height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [natural]);

  const scale = zoom === "fit" ? fitted : zoom;
  const step = (direction: 1 | -1) => {
    const next =
      direction === 1 ? ZOOMS.find((value) => value > scale + 0.001) : ZOOMS.findLast((value) => value < scale - 0.001);
    if (next !== undefined) setZoom(next);
  };

  return (
    <Box
      ref={frame}
      data-image-screen
      style={{
        position: "relative",
        height: "calc(100dvh - var(--app-shell-header-offset, 0rem) - 2 * var(--mantine-spacing-md))",
        overflow: "auto",
        borderRadius: fullScreen ? 0 : "var(--mantine-radius-md)",
        background: "#111",
        display: "grid",
        placeItems: "safe center",
      }}
    >
      {shown === undefined ? (
        <Loader color="gray" />
      ) : shown === "" ? (
        <Center p="xl">
          <Text c="gray.5">{t("image.missing")}</Text>
        </Center>
      ) : (
        <img
          src={shown}
          alt={name}
          draggable={false}
          onLoad={(event) =>
            setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
          }
          onClick={() => setZoom(zoom === "fit" && fitted < 1 ? 1 : "fit")}
          style={{
            gridArea: "1 / 1",
            width: natural ? natural.width * scale : undefined,
            maxWidth: natural ? "none" : "100%",
            margin: 16,
            cursor: zoom === "fit" && fitted < 1 ? "zoom-in" : "zoom-out",
            imageRendering: scale > 2 ? "pixelated" : undefined,
          }}
        />
      )}
      <Group
        gap={4}
        wrap="nowrap"
        p={4}
        style={{
          position: "sticky",
          bottom: 12,
          gridArea: "1 / 1",
          alignSelf: "end",
          borderRadius: "var(--mantine-radius-md)",
          background: "rgba(0, 0, 0, 0.6)",
        }}
      >
        {name !== "" && (
          <Text size="sm" c="gray.3" px="xs" maw={240} truncate>
            {name}
          </Text>
        )}
        <Control label={t("image.zoomOut")} onClick={() => step(-1)} disabled={scale <= ZOOMS[0]!}>
          <IconZoomOut size={18} />
        </Control>
        <Text size="sm" c="gray.3" w={48} ta="center" data-zoom>
          {Math.round(scale * 100)}%
        </Text>
        <Control label={t("image.zoomIn")} onClick={() => step(1)} disabled={scale >= ZOOMS.at(-1)!}>
          <IconZoomIn size={18} />
        </Control>
        <Control label={t("image.fit")} onClick={() => setZoom("fit")} disabled={zoom === "fit"}>
          <IconZoomReset size={18} />
        </Control>
        <Control label={t("image.actualSize")} onClick={() => setZoom(1)} disabled={scale === 1}>
          <IconArrowsMaximize size={18} />
        </Control>
        <Control label={t("image.download")} onClick={() => void files.save(url, name)} disabled={!shown}>
          <IconDownload size={18} />
        </Control>
        {document.fullscreenEnabled && (
          <Control
            label={fullScreen ? t("image.leaveFullScreen") : t("image.fullScreen")}
            onClick={() =>
              void (fullScreen ? document.exitFullscreen() : frame.current?.requestFullscreen())?.catch(() => {})
            }
          >
            {fullScreen ? <IconMinimize size={18} /> : <IconMaximize size={18} />}
          </Control>
        )}
      </Group>
    </Box>
  );
}

function Control({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} withArrow>
      <ActionIcon variant="subtle" color="gray.3" aria-label={label} onClick={onClick} disabled={disabled}>
        {children}
      </ActionIcon>
    </Tooltip>
  );
}
