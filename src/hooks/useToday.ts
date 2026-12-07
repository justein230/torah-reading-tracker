import { useSyncExternalStore } from 'react';
import { localDateStr, msUntilNextDay } from '../utils/dates.js';

// Tells React to re-read the date just after local midnight, and when the app comes back to the
// foreground (timers don't run reliably while a phone or laptop is asleep).
function subscribe(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    timer = setTimeout(() => { onChange(); schedule(); }, msUntilNextDay() + 1000);
  };
  schedule();
  document.addEventListener('visibilitychange', onChange);
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onChange);
  };
}

/** Today's local date (YYYY-MM-DD), kept current in an app left open or resumed on a later day. */
export function useToday(): string {
  return useSyncExternalStore(subscribe, () => localDateStr());
}
