import { useEffect, useRef } from 'react';

/** Tells the chat whether an agent window is still playing its work back, so HAI's answer waits for it. */
export function useReportPlaying(playing: boolean, onPlaying?: (playing: boolean) => void) {
  const report = useRef(onPlaying);
  report.current = onPlaying;
  useEffect(() => { report.current?.(playing); }, [playing]);
  useEffect(() => () => report.current?.(false), []);
}
