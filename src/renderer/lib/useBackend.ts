import { useCallback, useEffect, useState } from 'react';
import type { TimelineEvent } from '../../shared/sessions';
import type { PortSnapshot } from '../../shared/types';
import type { Verdict } from '../../shared/verdict';

const REFRESH_MS = 15_000;
const FROM_START = 0;

export interface Backend {
  snapshot: PortSnapshot | null;
  verdict: Verdict | null;
  events: TimelineEvent[];
  refresh: () => void;
}

/** Live snapshot plus the verdict and timeline derived from it. */
export function useBackend(): Backend {
  const [snapshot, setSnapshot] = useState<PortSnapshot | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const refresh = useCallback(() => {
    const api = window.phoneDoctor;
    void api.getSnapshot().then(setSnapshot);
    void api.getVerdict().then(setVerdict);
    void api.getTimeline(FROM_START).then(setEvents);
  }, []);
  useEffect(() => {
    refresh();
    const stop = window.phoneDoctor.onSnapshot(() => refresh());
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [refresh]);
  return { snapshot, verdict, events, refresh };
}
