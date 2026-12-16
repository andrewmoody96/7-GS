// A small (?) next to a heading that opens a closable sheet explaining that one section
// or feature, so the core-concept explainers don't take up room on the screen itself.

import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconHelp } from './icons';
import { Sheet } from './Sheet';

interface HelpButtonProps {
  /** What the sheet explains, e.g. "The bench". Also the button's accessible name. */
  title: string;
  children: ReactNode;
  kicker?: string;
}

export function HelpButton({ title, children, kicker = 'How it works' }: HelpButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="helpbtn" aria-label={`About: ${title}`} onClick={() => setOpen(true)}>
        <IconHelp width={18} height={18} aria-hidden="true" />
      </button>
      {/* Portaled: the button sits inside headings and paragraphs, which can't hold a <dialog>. */}
      {open
        ? createPortal(
            <Sheet
              open
              onClose={() => setOpen(false)}
              kicker={kicker}
              title={title}
              footer={
                <div className="actions">
                  <button type="button" className="btn btn--primary" onClick={() => setOpen(false)}>
                    Got it
                  </button>
                </div>
              }
            >
              <div className="helpsheet">{children}</div>
            </Sheet>,
            document.body,
          )
        : null}
    </>
  );
}
