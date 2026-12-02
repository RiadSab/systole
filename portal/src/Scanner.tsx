import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";

/** Reads QR codes from the phone's back camera until one is found. */
export function Scanner({ onFound, onClose }: { onFound: (text: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onFound);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    found.current = onFound;
  });

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setFailed(true);
      return;
    }
    let stream: MediaStream | undefined;
    let frame = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true })!;

    const scan = () => {
      const v = video.current;
      if (v && v.readyState >= v.HAVE_CURRENT_DATA && v.videoWidth) {
        // A smaller copy of the frame is enough to read a QR code, and much faster.
        const scale = Math.min(1, 640 / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * scale);
        canvas.height = Math.round(v.videoHeight * scale);
        context.drawImage(v, 0, 0, canvas.width, canvas.height);
        const code = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
        if (code?.data) {
          found.current(code.data);
          return;
        }
      }
      frame = requestAnimationFrame(scan);
    };

    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then(
      (s) => {
        if (stopped) {
          s.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = s;
        video.current!.srcObject = s;
        video.current!.play().catch(() => {});
        frame = requestAnimationFrame(scan);
      },
      () => setFailed(true),
    );

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="scanner">
      {failed ? (
        <p className="alert">{t("scan.failed")}</p>
      ) : (
        <>
          <video ref={video} muted playsInline />
          <p className="muted">{t("scan.hint")}</p>
        </>
      )}
      <button type="button" className="secondary" onClick={onClose}>
        {t("scan.close")}
      </button>
    </div>
  );
}
