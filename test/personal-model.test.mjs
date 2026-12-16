import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultTracker, logPersonal, reconcilePersonal, recoverResources } from '../firebase/personal-model.mjs';
import { personalTurnState } from '../firebase/personal-turn.mjs';
import { combatChanges, projectCombat, readPublicCombat } from '../firebase/combat-public.mjs';

const character = { id: 'alice', name: 'Alice', type: 'player', hp: 15, hpMax: 33, effects: [] };
const snapshot = { cycle: 's1', cursor: 't1', turn: 1, round: 1, roundTick: 0, revision: 1 };

test('legacy characters initialize once and duplicate snapshots produce no write', () => {
  const initial = reconcilePersonal(undefined, snapshot, character, 'init');
  assert.equal(initial.turn.reaction, true);
  assert.equal(reconcilePersonal(initial, snapshot, character, 'repeat'), undefined);
});

test('a replay preserves spent actions and a new turn restores them', () => {
  const initial = reconcilePersonal(undefined, snapshot, character, 'init');
  initial.turn = { action: false, bonus: false, reaction: false, movement: 60, maxMovement: 90 };
  initial.cursor.start = 1;
  initial.resources = { r0: { current: 1, max: 3, recovery: 'turn' }, r1: { current: 0, max: 1, recovery: 'round' } };
  assert.equal(reconcilePersonal(initial, { ...snapshot, revision: 2 }, { ...character, turnStarts: 1 }, 'replay'), undefined);
  const next = reconcilePersonal(initial, { ...snapshot, turn: 4, round: 2, roundTick: 1, revision: 4 },
    { ...character, turnStarts: 2 }, 'new');
  assert.equal(next.turn.movement, 90);
  assert.equal(next.turn.reaction, true);
  assert.equal(next.resources.r0.current, 3);
  assert.equal(next.resources.r1.current, 1);
  assert.equal(reconcilePersonal(next, { ...snapshot, cycle: 'older', revision: 3 }, character, 'stale'), undefined);
});

test('history is bounded and rest recovery matches the configured rest', () => {
  const personal = defaultTracker({ resources: { r0: { current: 1, max: 3, recovery: 'short' }, r1: { current: 1, max: 3, recovery: 'long' } } });
  for (let i = 0; i < 30; i++) logPersonal(personal, { id: String(i), round: 1, label: 'Registro' });
  assert.equal(personal.history.length, 20);
  assert.equal(personal.history[0].id, '29');
  recoverResources(personal, 'short');
  assert.equal(personal.resources.r0.current, 3);
  assert.equal(personal.resources.r1.current, 1);
});

test('remaining turns wrap to the next round', () => {
  const combat = { activeId: 'bruno', combatants: [character, { id: 'bruno' }] };
  assert.equal(personalTurnState(combat, character).kind, 'next');
  assert.equal(personalTurnState({ ...combat, activeId: 'alice' }, character).kind, 'current');
});

test('the public projection updates timers and omits creature PV and notes', () => {
  const encounter = {
    combatants: [{ ...character, notes: 'Privado', effects: [{ label: 'Bênção', color: '#aaaaaa', concentration: true, expiry: { mode: 'round', at: 4 } }] },
      { id: 'golem', name: 'Golem', type: 'enemy', hp: 80, hpMax: 100 }],
    activeId: 'alice', round: 2, turn: 3, turnClock: { cycle: 's1', cursor: 't3', roundTick: 2 },
  };
  const raw = projectCombat(encounter, () => 'healthy');
  const visible = readPublicCombat(raw);
  assert.equal(visible.combatants[0].effects[0].duration, 2);
  assert.equal(visible.combatants[1].hp, undefined);
  assert.equal(visible.combatants[0].notes, undefined);
  encounter.turnClock.roundTick = 3;
  assert.ok(Object.keys(combatChanges(raw, projectCombat(encounter, () => 'healthy'))).some(path => path.endsWith('/effects')));
});
