import React, { useEffect, useState } from 'react';
import './CollapsibleRow.css';

interface CollapsibleRowProps {
  summary: React.ReactNode;
  children: React.ReactNode;
  accentColor?: string;
  /** Content pinned to the top-right corner of the card, above the (vertically centered) arrow. */
  corner?: React.ReactNode;
  /**
   * Controls shown on the collapsed card itself, bottom-right like a ReadingRow's footer. They sit
   * beside the summary button rather than inside it, since a button can't contain buttons.
   */
  actions?: React.ReactNode;
  /**
   * Mount the (still collapsed) children once the browser is idle instead of on first open, so a heavy
   * body doesn't make the opening tap stall the slide animation on slow phones.
   */
  preload?: boolean;
}

/** Runs `fn` when the browser is idle (or shortly, where requestIdleCallback is missing); returns a canceller. */
function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(fn);
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 200);
  return () => window.clearTimeout(id);
}

export function CollapsibleRow({ summary, children, accentColor, corner, actions, preload = false }: Readonly<CollapsibleRowProps>) {
  const [open, setOpen] = useState(false);
  // Children mount on first open (or when idle, with preload) and stay mounted so the collapse animation
  // still has content to hide; never-opened rows cost nothing in the DOM.
  const [everOpened, setEverOpened] = useState(false);
  useEffect(() => {
    if (preload) return whenIdle(() => setEverOpened(true));
  }, [preload]);
  const toggle = () => {
    setEverOpened(true);
    setOpen(o => !o);
  };
  return (
    <div className={`collapsible-row${open ? ' open' : ''}${actions ? ' has-actions' : ''}`}>
      <div className="collapsible-head">
        <button
          type="button"
          className="collapsible-summary"
          style={accentColor ? { borderLeftColor: accentColor } : undefined}
          onClick={toggle}
        >
          {summary}
          {corner && <div className="collapsible-corner">{corner}</div>}
        </button>
        {actions && <div className="collapsible-actions">{actions}</div>}
      </div>
      <div className="collapsible-slider">
        <div className="collapsible-inner">{everOpened && children}</div>
      </div>
    </div>
  );
}
