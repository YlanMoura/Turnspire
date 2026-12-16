const publicHealth = new Set(['', 'healthy', 'bloodied', 'dying', 'stable']);
const combatantTypes = new Set(['player', 'enemy', 'npc']);
const portraitPattern = /^data:image\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/=]+$/;
export const portraitLimit = 3_600_000;

export function publicPortrait(token) {
  return typeof token === 'string' && token.length <= portraitLimit && portraitPattern.test(token) ? token : '';
}

export function roomCombatantKey(id) {
  return 'c' + encodeURIComponent(String(id)).replaceAll('.', '%2E');
}

const canShareHp = (type) => type === 'player';
const counter = (value) => Number.isSafeInteger(value) && value > 0 ? value : 1;

function publicFields(person, healthStatus) {
  const type = combatantTypes.has(person.type) ? person.type : 'npc';
  const initiative = Number(person.initiative);
  const result = {
    name: String(person.name || 'Combatente').slice(0, 32),
    initiative: Number.isFinite(initiative) ? initiative : 0,
    type,
    healthStatus: publicHealth.has(healthStatus) ? healthStatus : '',
  };
  const token = publicPortrait(person.token);
  if (token) result.token = token;
  const healthMode = person.healthMode ?? person.healthStatus;
  if (canShareHp(type) && (healthMode === 'auto' || publicHealth.has(healthMode))) result.healthMode = healthMode;
  if (canShareHp(type) && Number.isSafeInteger(person.hpMax) && person.hpMax > 0) {
    result.hpMax = person.hpMax;
    result.hp = Number.isSafeInteger(person.hp) ? Math.min(person.hpMax, Math.max(0, person.hp)) : 0;
  }
  if (type === 'player') {
    if (Number.isSafeInteger(person.tempHp) && person.tempHp > 0) result.tempHp = person.tempHp;
    if (Number.isSafeInteger(person.armorClass) && person.armorClass >= 0) result.armorClass = person.armorClass;
  }
  if (person.turnStarts) result.turnStarts = person.turnStarts;
  if (person.turnEnds) result.turnEnds = person.turnEnds;
  const effects = Object.values(person.effects || {}).filter(effect => typeof effect?.label === 'string' && effect.label.trim());
  if (effects.length) result.effects = effects.map(effect => ({
    label: effect.label.trim().slice(0, 24),
    color: /^#[a-fA-F0-9]{6}$/.test(effect.color) ? effect.color : '#9a6cff',
    ...(effect.mode ? { mode: effect.mode } : {}),
    ...(effect.icon ? { icon: effect.icon } : {}),
    ...(effect.untilTarget ? { untilTarget: effect.untilTarget } : {}),
    ...(Number.isSafeInteger(effect.duration) ? { duration: effect.duration } : {}),
    ...(Number.isSafeInteger(effect.intensity) ? { intensity: effect.intensity } : {}),
    ...(effect.concentration === true ? { concentration: true } : {}),
  }));
  return result;
}

export function projectStaff(encounter) {
  return Object.fromEntries(encounter.combatants.map(person => [roomCombatantKey(person.id), {
    notes: String(person.notes ?? '').slice(0, 1500),
    hp: Number.isSafeInteger(person.hp) ? person.hp : 0,
    hpMax: Number.isSafeInteger(person.hpMax) ? person.hpMax : 0,
    healthMode: person.healthStatus || 'healthy',
  }]));
}

export function projectCombat(encounter, getHealth) {
  const order = [];
  const combatants = {};
  const completed = encounter.turnClock?.completedByRound?.[encounter.round] || [];
  for (const person of encounter.combatants) {
    const id = roomCombatantKey(person.id);
    order.push(id);
    const effects = (person.effects || []).map(effect => {
      if (effect.expiry?.mode === 'round') return {
        ...effect, duration: Math.max(0, effect.expiry.at - (encounter.turnClock?.roundTick || 0)),
      };
      return effect;
    });
    combatants[id] = publicFields({ ...person, effects }, getHealth(person));
  }
  return {
    version: 1,
    round: counter(encounter.round),
    turn: counter(encounter.turn),
    activeId: encounter.activeId == null ? '' : roomCombatantKey(encounter.activeId),
    cycle: encounter.turnClock?.cycle || '',
    cursor: encounter.turnClock?.cursor || '',
    roundTick: encounter.turnClock?.roundTick || 0,
    ...(completed.length ? { completed: completed.map(roomCombatantKey) } : {}),
    ...(order.length ? { order, combatants } : {}),
  };
}

export function readPublicCombat(snapshot) {
  const data = snapshot?.version === 1 ? snapshot : {};
  const order = Object.values(data.order || {});
  const combatants = [];
  for (const id of order) {
    if (typeof id !== 'string' || !Object.hasOwn(data.combatants || {}, id)) continue;
    const person = data.combatants[id];
    if (!person || typeof person !== 'object') continue;
    combatants.push({ ...publicFields(person, person.healthStatus), id });
  }
  return {
    combatants,
    activeId: typeof data.activeId === 'string' && data.activeId ? data.activeId : null,
    round: counter(data.round),
    turn: counter(data.turn),
    cycle: data.cycle || '',
    cursor: data.cursor || '',
    roundTick: data.roundTick || 0,
    completed: data.cycle ? Object.values(data.completed || {}) : null,
    revision: data.revision || 0,
  };
}

function sameValue(before, after) {
  if (before === after) return true;
  if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) return false;
  return before.every((value, index) => {
    const next = after[index];
    return typeof value === 'string' ? value === next :
      ['label', 'color', 'mode', 'duration', 'intensity', 'concentration', 'icon', 'untilTarget'].every(key => value?.[key] === next?.[key]);
  });
}

export function combatChanges(before, after) {
  const changes = {};
  for (const key of ['version', 'round', 'turn', 'activeId', 'order', 'cycle', 'cursor', 'roundTick', 'revision', 'completed']) {
    if (!sameValue(before[key], after[key])) changes[key] = after[key] ?? null;
  }
  const oldRoster = before.combatants ?? {};
  const newRoster = after.combatants ?? {};
  for (const [id, person] of Object.entries(newRoster)) {
    const previous = oldRoster[id];
    if (!previous) {
      changes['combatants/' + id] = person;
      continue;
    }
    for (const field of new Set([...Object.keys(previous), ...Object.keys(person)])) {
      if (!sameValue(previous[field], person[field])) changes['combatants/' + id + '/' + field] = person[field] ?? null;
    }
  }
  for (const id of Object.keys(oldRoster)) {
    if (!Object.hasOwn(newRoster, id)) changes['combatants/' + id] = null;
  }
  return changes;
}
