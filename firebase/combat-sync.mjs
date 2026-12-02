import { get, ref, update } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { combatChanges, projectCombat } from './combat-public.mjs';
import { db } from './firebase-room.mjs';

export function publishCombat(roomId, tracker, reportError) {
  const publicRef = ref(db, `combatPublic/${roomId}`);
  let stopped = false;
  let pending = false;
  let running = false;
  let confirmed;
  let errorShown = false;

  function schedule() {
    if (stopped) return;
    pending = true;
    if (running) return;
    running = true;
    queueMicrotask(flush);
  }

  async function flush() {
    if (stopped) return;
    pending = false;
    try {
      if (confirmed === undefined) confirmed = (await get(publicRef)).val() ?? {};
      if (stopped) return;
      const snapshot = projectCombat(tracker.snapshot(), tracker.health);
      const changes = combatChanges(confirmed, snapshot);
      if (Object.keys(changes).length) await update(publicRef, changes);
      confirmed = snapshot;
      errorShown = false;
    } catch {
      if (!stopped && !errorShown) {
        errorShown = true;
        reportError();
      }
    } finally {
      running = false;
      if (pending) schedule();
    }
  }

  const unsubscribe = tracker.onChange(schedule);
  schedule();
  return () => {
    stopped = true;
    unsubscribe();
  };
}
