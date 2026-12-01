/** What to tell the person when the camera could not be opened (getUserMedia's error), ending with what to do `instead` when there is another way. */
export function cameraFailureMessage(err: unknown, instead = ""): string {
  const name = err instanceof DOMException ? err.name : "";
  const tail = instead === "" ? "" : ` ${instead}`;
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return `Camera permission denied. Allow camera access for Dadi in System Settings, Privacy & Security.${tail}`;
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return `No camera matched. Connect a webcam or Continuity Camera.${tail}`;
  }
  if (name === "NotReadableError") {
    return `Camera is in use by another app. Close it and try again.${tail}`;
  }
  const detail = err instanceof Error && err.message ? err.message : String(err);
  return `Couldn't open the camera (${detail}).${tail}`;
}
