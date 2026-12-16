import { get, ref, update } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { combatChanges, projectCombat, projectStaff } from './combat-public.mjs';
import { db } from './firebase-room.mjs';

export function publishCombat(roomId, tracker, reportError, shareStaff) {
  const publicRef = ref(db, `combatPublic/${roomId}`);
  const staffRef = ref(db, `roomStaff/${roomId}`);
  let stopped = false;
  let pending = false;
  let running = false;
  let confirmed;
  let confirmedStaff;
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
      if (confirmed === undefined) {
        const [publicData, staffData] = await Promise.all([get(publicRef), get(staffRef)]);
        confirmed = publicData.val() ?? {};
        confirmedStaff = staffData.val() ?? {};
      }
      if (stopped) return;
      const encounter = tracker.snapshot();
      const snapshot = projectCombat(encounter, tracker.health);
      snapshot.revision = confirmed.revision;
      if (Object.keys(combatChanges(confirmed, snapshot)).length) snapshot.revision = (confirmed.revision || 0) + 1;
      const staff = shareStaff() ? projectStaff(encounter) : {};
      const changes = {};
      for (const [path, value] of Object.entries(combatChanges(confirmed, snapshot))) {
        changes[`combatPublic/${roomId}/${path}`] = value;
      }
      for (const [path, value] of Object.entries(combatChanges({ combatants: confirmedStaff }, { combatants: staff }))) {
        changes[`roomStaff/${roomId}/${path.slice('combatants/'.length)}`] = value;
      }
      if (Object.keys(changes).length) await update(ref(db), changes);
      confirmed = snapshot;
      confirmedStaff = staff;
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
  return {
    refresh: schedule,
    stop() {
      stopped = true;
      unsubscribe();
    },
  };
}
