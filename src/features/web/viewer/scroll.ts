/** The most px of scroll the viewer may show ahead of the page, which is the picture the session keeps beyond the viewport. */
export function createScrollPredictor(bleed: number) {
  let ahead = 0;
  let known = 0;
  return {
    /** A wheel of `delta` px sent: the picture may lead the page by up to the bleed. Returns the offset to show. */
    predict(delta: number): number {
      ahead = Math.max(-bleed, Math.min(bleed, ahead + delta));
      return ahead;
    },
    /** A frame arrived with the page at `scrollY`: the scroll it has made since the last frame is no longer ahead. Returns the offset to show. */
    confirm(scrollY: number): number {
      const moved = scrollY - known;
      known = scrollY;
      ahead = ahead > 0 ? Math.max(0, ahead - Math.max(0, moved)) : Math.min(0, ahead - Math.min(0, moved));
      return ahead;
    },
    offset: (): number => ahead,
  };
}
