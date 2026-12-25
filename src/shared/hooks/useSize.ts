import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** The width and height in px of an element's border box. */
export type Size = { width: number; height: number };

/** The size of the element the returned ref is put on, measured before the paint it first appears in and again whenever it changes; zero until it has been. The element may come later than its component, or be replaced (a list behind a loading state). */
export function useSize<Element extends HTMLElement>(): [RefObject<Element | null>, Size] {
  const ref = useRef<Element>(null);
  const watched = useRef<{ element: Element; observer: ResizeObserver } | null>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  // Runs after every render, since nothing else says that the ref moved to another element; it does work only when it has.
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === (watched.current?.element ?? null)) {
      return;
    }
    watched.current?.observer.disconnect();
    watched.current = null;
    if (element === null) {
      return;
    }
    const measure = (width: number, height: number) => setSize((current) => (current.width === width && current.height === height ? current : { width, height }));
    const box = element.getBoundingClientRect();
    measure(box.width, box.height);
    const observer = new ResizeObserver(([entry]) => {
      const border = entry!.borderBoxSize[0]!;
      measure(border.inlineSize, border.blockSize);
    });
    observer.observe(element);
    watched.current = { element, observer };
  });
  useLayoutEffect(
    () => () => {
      watched.current?.observer.disconnect();
      watched.current = null;
    },
    [],
  );
  return [ref, size];
}
