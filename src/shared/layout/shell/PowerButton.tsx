import { powerOff } from "../../../contexts/connection";
import { PowerGlass } from "../../ui/PowerButton";

/** The title bar's power button while connected: a lit orb that powers dadi off (remembered across launches); the mark screen's orb brings it back. */
export function PowerButton() {
  return <PowerGlass label="Power off dadi" on size={22} onClick={() => void powerOff()} />;
}
