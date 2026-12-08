import { useEffect, useRef, useState } from "react";
import { cameraFailureMessage } from "../../lib/camera";
import { Modal } from "../../overlay/Modal";
import { Button, ButtonGroup } from "../../ui/Button";
import { Icon } from "../../ui/Icon";

/** Props of {@link CameraModal}. */
export type CameraModalProps = {
  open: boolean;
  /** The photo the person chose to use, as a JPEG file. */
  onUse: (photo: File) => void;
  onClose: () => void;
  /** Opens the camera; the device's own by default. A test or the gallery passes a stream of its own. */
  openStream?: () => Promise<MediaStream>;
};

type Phase = { kind: "starting" } | { kind: "live" } | { kind: "shot"; url: string; file: File } | { kind: "failed"; message: string };

/** The device's camera, as getUserMedia gives it: video only, the front camera's natural size. */
function macCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(new Error("this window has no camera access"));
  }
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { width: { ideal: 1920 }, height: { ideal: 1080 } } });
}

/** The name a photo is saved under: `Photo 2026-11-30 21.40.12.jpg`, in local time. */
export function photoName(at: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `Photo ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}.jpg`;
}

/**
 * A photo from the device's camera for the draft, in the one centred modal: the live view with a shutter, then the shot with
 * Retake and Use photo. The camera is on only while the live view shows: it stops on the shot, on Cancel, Escape or a click
 * outside, and when the modal goes. A refused, missing or busy camera says so in plain words with Try again.
 */
export function CameraModal({ open, onUse, onClose, openStream = macCamera }: CameraModalProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [attempt, setAttempt] = useState(0);
  const live = open && (phase.kind === "starting" || phase.kind === "live");

  useEffect(() => {
    if (!live) {
      return undefined;
    }
    let stream: MediaStream | null = null;
    let gone = false;
    void openStream().then(
      async (opened) => {
        if (gone) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        const el = video.current;
        if (el !== null) {
          el.srcObject = opened;
          el.muted = true;
          el.playsInline = true;
          await Promise.resolve(el.play()).catch(() => undefined);
        }
        setPhase({ kind: "live" });
      },
      (err: unknown) => {
        if (!gone) {
          setPhase({ kind: "failed", message: cameraFailureMessage(err) });
        }
      },
    );
    return () => {
      gone = true;
      stream?.getTracks().forEach((track) => track.stop());
      if (video.current !== null) {
        video.current.srcObject = null;
      }
    };
  }, [live, attempt, openStream]);

  useEffect(() => {
    if (!open) {
      setPhase((current) => {
        if (current.kind === "shot") {
          URL.revokeObjectURL(current.url);
        }
        return { kind: "starting" };
      });
    }
  }, [open]);

  const shoot = () => {
    const el = video.current;
    if (el === null || el.videoWidth === 0) {
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = el.videoWidth;
    canvas.height = el.videoHeight;
    canvas.getContext("2d")!.drawImage(el, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob === null) {
          setPhase({ kind: "failed", message: "Couldn't take the photo. Try again." });
          return;
        }
        const file = new File([blob], photoName(new Date()), { type: "image/jpeg" });
        setPhase({ kind: "shot", url: URL.createObjectURL(file), file });
      },
      "image/jpeg",
      0.9,
    );
  };
  const retake = () => {
    if (phase.kind === "shot") {
      URL.revokeObjectURL(phase.url);
    }
    setPhase({ kind: "starting" });
  };
  const use = () => {
    if (phase.kind === "shot") {
      onUse(phase.file);
      onClose();
    }
  };

  return (
    <Modal open={open} onClose={onClose} label="Take a photo" panelClassName="camera-panel">
      <div className="camera-view">
        <video ref={video} aria-label="Camera" className={phase.kind === "shot" || phase.kind === "failed" ? "hidden" : ""} />
        {phase.kind === "shot" ? <img src={phase.url} alt="The photo just taken" /> : null}
        {phase.kind === "starting" ? <span className="camera-note">Opening the camera…</span> : null}
        {phase.kind === "failed" ? (
          <div role="alert" className="camera-note camera-note--failed">
            <Icon name="camera" size={22} />
            <span>{phase.message}</span>
          </div>
        ) : null}
      </div>
      <ButtonGroup justify="flex-end">
        {phase.kind === "shot" ? (
          <>
            <Button tone="quiet" size="xl" onClick={retake}>
              Retake
            </Button>
            <Button tone="fill" size="xl" onClick={use}>
              Use photo
            </Button>
          </>
        ) : phase.kind === "failed" ? (
          <>
            <Button tone="quiet" size="xl" onClick={onClose}>
              Cancel
            </Button>
            <Button tone="sage" size="xl" icon="retry" onClick={() => { setPhase({ kind: "starting" }); setAttempt((n) => n + 1); }}>
              Try again
            </Button>
          </>
        ) : (
          <>
            <Button tone="quiet" size="xl" onClick={onClose}>
              Cancel
            </Button>
            <Button tone="fill" size="xl" icon="camera" disabled={phase.kind !== "live"} onClick={shoot}>
              Take photo
            </Button>
          </>
        )}
      </ButtonGroup>
    </Modal>
  );
}
