/** What the mock page shows besides its fixed layout. */
export type MockPageState = { title: string; clicks: { x: number; y: number; age: number }[]; typed: string; scroll: number; hover: boolean };

/** Paints a believable web page, a header, a hero, rows of text and a sign-in form, on `context` at `width` by `height`: stand-in pixels for the mock session and the frozen snapshots. */
export function paintPage(context: CanvasRenderingContext2D, width: number, height: number, state: MockPageState): void {
  context.fillStyle = "#fbfaf7";
  context.fillRect(0, 0, width, height);
  context.save();
  context.translate(0, -state.scroll);
  context.fillStyle = "#1f2a24";
  context.fillRect(0, 0, width, 56);
  context.fillStyle = "#f2efe8";
  context.font = "600 18px system-ui, sans-serif";
  context.fillText(state.title, 24, 34);
  context.fillStyle = "#dfe8e0";
  context.fillRect(24, 88, width - 48, 180);
  context.fillStyle = "#1f2a24";
  context.font = "700 28px system-ui, sans-serif";
  context.fillText("Welcome back", 48, 150);
  context.font = "15px system-ui, sans-serif";
  context.fillStyle = "#4b5a50";
  context.fillText("This is a stand-in page drawn by the dev mock, not a real site.", 48, 184);
  context.fillStyle = state.hover ? "#2f6b4f" : "#3f7f60";
  context.beginPath();
  context.roundRect(48, 208, 132, 36, 10);
  context.fill();
  context.fillStyle = "#fff";
  context.fillText("Continue", 82, 231);
  for (let row = 0; row < 14; row += 1) {
    context.fillStyle = row % 3 === 0 ? "#cfd8d1" : "#e6ebe6";
    context.fillRect(24, 296 + row * 34, Math.max(120, (width - 48) * (0.55 + ((row * 37) % 40) / 100)), 14);
  }
  context.fillStyle = "#fff";
  context.strokeStyle = "#c5cdc6";
  context.beginPath();
  context.roundRect(width - 340, 100, 300, 44, 8);
  context.fill();
  context.stroke();
  context.fillStyle = "#1f2a24";
  context.font = "15px system-ui, sans-serif";
  context.fillText(state.typed === "" ? "" : state.typed, width - 328, 128);
  context.restore();
  for (const click of state.clicks) {
    context.strokeStyle = `rgba(63,127,96,${Math.max(0, 1 - click.age / 400)})`;
    context.lineWidth = 3;
    context.beginPath();
    context.arc(click.x * width, click.y * height, 8 + click.age / 12, 0, Math.PI * 2);
    context.stroke();
  }
}

/** A still of the mock page as an address, for the snapshot poster of a frozen tab. */
export function snapshotDataUrl(title: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 600;
  const context = canvas.getContext("2d");
  if (context === null) {
    return "";
  }
  paintPage(context, canvas.width, canvas.height, { title, clicks: [], typed: "", scroll: 0, hover: false });
  return canvas.toDataURL("image/png");
}

/** A stand-in page icon for fixtures: a rounded square with a dot, in a hue taken from the tab's id, as small SVG as a real favicon. */
export function faviconDataUrl(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 97 + ch.charCodeAt(0) * 53) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="hsl(${hash} 42% 52%)"/><circle cx="16" cy="16" r="6" fill="rgba(255,255,255,0.88)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
