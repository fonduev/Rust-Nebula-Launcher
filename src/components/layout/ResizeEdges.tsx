import { getCurrentWindow } from "@tauri-apps/api/window";

const edges = {
  North: "top-0 inset-x-2 h-1 cursor-n-resize",
  South: "bottom-0 inset-x-2 h-1 cursor-s-resize",
  West: "left-0 inset-y-2 w-1 cursor-w-resize",
  East: "right-0 inset-y-2 w-1 cursor-e-resize",
  NorthWest: "left-0 top-0 size-2 cursor-nw-resize",
  NorthEast: "right-0 top-0 size-2 cursor-ne-resize",
  SouthWest: "left-0 bottom-0 size-2 cursor-sw-resize",
  SouthEast: "right-0 bottom-0 size-2 cursor-se-resize",
};

// The compositor needs the original pointer press to start a Wayland resize.
export function ResizeEdges() {
  return (Object.keys(edges) as (keyof typeof edges)[]).map(direction => (
    <div aria-hidden key={direction} className={`fixed z-[220] ${edges[direction]}`}
      onMouseDown={event => {
        if (event.button !== 0) return;
        event.preventDefault();
        void getCurrentWindow().startResizeDragging(direction).catch(() => {});
      }} />
  ));
}
