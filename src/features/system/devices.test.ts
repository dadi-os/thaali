import { describe, expect, it } from "vitest";
import { onlineDevices } from "./SystemTile";

describe("onlineDevices", () => {
  it("keeps only the devices online now, by name, never the offline or waiting ones", () => {
    const clients = [
      { node_name: "phone", online: true, pending: false },
      { node_name: "laptop", online: false, pending: false },
      { node_name: "tablet", online: false, pending: true },
      { node_name: "mac", online: true, pending: false },
    ];
    expect(onlineDevices(clients).map((c) => c.node_name)).toEqual(["mac", "phone"]);
    expect(onlineDevices([{ node_name: "laptop", online: false }])).toEqual([]);
  });
});
