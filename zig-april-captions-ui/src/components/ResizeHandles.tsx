import { useEffect, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';

type Direction = 'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest';

const EDGE = 6;
const CORNER = 12;

const HANDLES: { dir: Direction; cursor: string; style: React.CSSProperties }[] = [
  { dir: 'North', cursor: 'ns-resize', style: { top: 0, left: CORNER, right: CORNER, height: EDGE } },
  { dir: 'South', cursor: 'ns-resize', style: { bottom: 0, left: CORNER, right: CORNER, height: EDGE } },
  { dir: 'West', cursor: 'ew-resize', style: { left: 0, top: CORNER, bottom: CORNER, width: EDGE } },
  { dir: 'East', cursor: 'ew-resize', style: { right: 0, top: CORNER, bottom: CORNER, width: EDGE } },
  { dir: 'NorthWest', cursor: 'nwse-resize', style: { top: 0, left: 0, width: CORNER, height: CORNER } },
  { dir: 'SouthEast', cursor: 'nwse-resize', style: { bottom: 0, right: 0, width: CORNER, height: CORNER } },
  { dir: 'NorthEast', cursor: 'nesw-resize', style: { top: 0, right: 0, width: CORNER, height: CORNER } },
  { dir: 'SouthWest', cursor: 'nesw-resize', style: { bottom: 0, left: 0, width: CORNER, height: CORNER } },
];

// The window has no native frame (decorations: false), so these edges stand in for its resize borders.
export function ResizeHandles() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    const sync = () => win.isMaximized().then(setMaximized).catch(() => {});
    sync();
    const unlisten = win.onResized(sync);
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  if (maximized) return null;

  return (
    <>
      {HANDLES.map(({ dir, cursor, style }) => (
        <div
          key={dir}
          style={{ position: 'fixed', zIndex: 9999, cursor, ...style }}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            getCurrentWindow().startResizeDragging(dir).catch(console.error);
          }}
        />
      ))}
    </>
  );
}
