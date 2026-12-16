import {
  get, onChildAdded, onChildChanged, onDisconnect, onValue, ref, remove,
  runTransaction, serverTimestamp, set,
} from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { db, newId } from './firebase-room.mjs';

export function watchPlayerSession(roomId, uid, { onRole, onReceipt, onConnection }) {
  const mailbox = ref(db, `roomActions/${roomId}/${uid}`);
  const presence = ref(db, `roomPresence/${roomId}/${uid}/${newId()}`);
  let connection = 0;
  let connected = false;
  let active = true;
  let timeOffset = 0;
  onValue(ref(db, '.info/serverTimeOffset'), snapshot => { timeOffset = snapshot.val() || 0; });

  async function announce() {
    const generation = ++connection;
    if (!connected || !active) return;
    try {
      await onDisconnect(presence).remove();
      if (generation === connection) await set(presence, true);
    } catch {
      // The room may have closed while the client was reconnecting.
    }
  }

  onValue(ref(db, '.info/connected'), snapshot => {
    connected = snapshot.val() === true;
    onConnection(connected);
    void announce();
  });
  onValue(ref(db, `roomModerators/${roomId}/${uid}`), snapshot => onRole(snapshot.val() === true), () => onRole(false));
  onValue(mailbox, snapshot => onReceipt(snapshot.val()));
  return {
    send(kind, fields = {}, id = newId(), immediate = false) {
      const time = immediate ? Date.now() + Math.round(timeOffset) - 1000 : serverTimestamp();
      return set(mailbox, { id, time, status: 'pending', kind, ...fields });
    },
    async leave() {
      active = false;
      connection++;
      if (connected) await remove(presence).catch(() => {});
      return () => { active = true; void announce(); };
    },
  };
}

export function watchHostSession(roomId, { onPresence, onModerators, apply, report }) {
  const roles = ref(db, `roomModerators/${roomId}`);
  const actions = ref(db, `roomActions/${roomId}`);
  let running = true;
  let queue = Promise.resolve();
  const stopPresence = onValue(ref(db, `roomPresence/${roomId}`), snap => onPresence(snap.val() || {}), report);
  const stopRoles = onValue(roles, snap => onModerators(snap.val() || {}), report);

  function receive(snapshot) {
    const candidate = snapshot.val();
    if (candidate?.status !== 'pending') return;
    queue = queue.then(async () => {
      if (!running) return;
      const claimed = await runTransaction(snapshot.ref, current => {
        if (current?.id === candidate.id && current.time === candidate.time && current.status === 'pending') {
          return { ...current, status: 'processing' };
        }
      }, { applyLocally: false });
      if (!claimed.committed) return;
      const request = claimed.snapshot.val();
      let applied = false;
      try {
        if (running && Date.now() - request.time <= 120_000) {
          const own = request.kind === 'self';
          const permission = await get(ref(db, own
            ? `rooms/${roomId}/characters/${snapshot.key}/${request.target}`
            : `roomModerators/${roomId}/${snapshot.key}`));
          const value = permission.val();
          if (running && (own ? typeof value === 'string' : value === true)) {
            applied = await apply(own ? { ...request, target: value } : request, own);
          }
        }
      } catch {
        report();
      }
      await runTransaction(snapshot.ref, current => {
        if (current?.id === request.id && current.time === request.time && current.status === 'processing') {
          return {
            id: request.id, time: request.time, status: applied ? 'applied' : 'rejected',
            ...(applied && Number.isSafeInteger(applied.amount) ? { amount: applied.amount } : {}),
          };
        }
      }, { applyLocally: false });
    }).catch(report);
  }

  const stopNew = onChildAdded(actions, receive, report);
  const stopChanged = onChildChanged(actions, receive, report);
  return () => {
    running = false;
    stopPresence();
    stopRoles();
    stopNew();
    stopChanged();
  };
}
