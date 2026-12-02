import { Alert, Center, Loader, Stack, Text } from "@mantine/core";
import { IconCameraOff } from "@tabler/icons-react";
import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";

/**
 * Reads QR codes from the camera: each frame goes through jsQR (bundled, pure JavaScript, the same in every browser
 * and the desktop app), until `onText` takes one (answers true), when the camera stops. It stops too as this closes.
 * The camera is asked for here alone, for video without sound.
 */
export function QrScanner({ onText }: { onText: (text: string) => boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "running" | "failed">(() =>
    typeof navigator.mediaDevices?.getUserMedia === "function" ? "starting" : "failed",
  );
  const take = useRef(onText);
  useEffect(() => {
    take.current = onText;
  }, [onText]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const stop = () => {
      stopped = true;
      cancelAnimationFrame(frame);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
    const scan = () => {
      if (stopped) return;
      const element = video.current;
      if (element && context && element.readyState >= element.HAVE_CURRENT_DATA && element.videoWidth > 0) {
        canvas.width = element.videoWidth;
        canvas.height = element.videoHeight;
        context.drawImage(element, 0, 0);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
        if (code && take.current(code.data)) return stop();
      }
      frame = requestAnimationFrame(scan);
    };
    if (!navigator.mediaDevices?.getUserMedia) return;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (opened) => {
        stream = opened;
        if (stopped) return stop();
        if (video.current) {
          video.current.srcObject = opened;
          await video.current.play();
        }
        setState("running");
        scan();
      })
      .catch(() => {
        if (!stopped) setState("failed");
      });
    return stop;
  }, []);

  if (state === "failed") {
    return (
      <Alert color="orange" icon={<IconCameraOff />} data-camera-failed>
        {t("encryption.cameraFailed")}
      </Alert>
    );
  }
  return (
    <Stack gap="xs">
      <div style={{ position: "relative", borderRadius: "var(--mantine-radius-md)", overflow: "hidden" }}>
        <video ref={video} muted playsInline style={{ width: "100%", display: "block" }} data-qr-video />
        {state === "starting" && (
          <Center pos="absolute" inset={0}>
            <Loader />
          </Center>
        )}
      </div>
      <Text size="sm" c="dimmed">
        {t("encryption.scanHint")}
      </Text>
    </Stack>
  );
}
