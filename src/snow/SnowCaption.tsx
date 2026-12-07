import React, { useEffect, useState } from 'react';

interface SnowCaptionProps {
  /** Called once the line has faded, so it is not shown again this session. */
  onDone: () => void;
}

/** One quiet line for a reader's first snow. It fades by itself. */
export const SnowCaption: React.FC<SnowCaptionProps> = ({ onDone }) => {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const show = window.setTimeout(() => setShown(true), 1800);
    const hide = window.setTimeout(() => setShown(false), 8500);
    const done = window.setTimeout(onDone, 9600);
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
      window.clearTimeout(done);
    };
  }, [onDone]);

  return (
    <p
      role="status"
      className="label pointer-events-none fixed bottom-20 left-4 z-[61] border border-line bg-canvas px-3 py-2 transition-opacity duration-[900ms] ease-[var(--ease)] sm:bottom-6 sm:left-6"
      style={{ opacity: shown ? 1 : 0 }}
    >
      The first snow has come.
    </p>
  );
};
