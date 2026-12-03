import { powerOff } from "../../../contexts/connection";
import { IconButton } from "../../ui/Button";

/** The title bar's power button while connected: powers dadi off (remembered across launches); the mark screen's power button brings it back. */
export function PowerButton() {
  return <IconButton icon="power" label="Power off dadi" size={28} iconSize={15} className="rounded-full" onClick={() => void powerOff()} />;
}
