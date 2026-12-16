export const recoveryLabels = { manual: 'Manual', turn: 'Início de turno', round: 'Início de rodada', short: 'Descanso curto', long: 'Descanso longo' };
export const displayLabels = { dots: 'Círculos', segments: 'Segmentos', bar: 'Barra', number: 'Número' };
export const iconLabels = { '': 'Sem ícone', star: 'Estrela', focus: 'Foco', ward: 'Escudo', spark: 'Faísca' };
export const iconSymbols = { star: '✦', focus: '◇', ward: '⬟', spark: '↯' };
export const dieTypes = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
export const roundDurationLabels = { indefinite: 'Indefinida', round: 'Rodadas', start: 'Até o início do turno do alvo', end: 'Até o fim do turno do alvo', manual: 'Remoção manual' };

export const clampResource = (value, max) => Math.min(max, Math.max(0, Math.round(Number(value) || 0)));
export const resourceList = tracker => Object.entries(tracker.resources || {}).sort((a, b) => a[1].order - b[1].order);
export const privateConditionKey = label => [...new TextEncoder().encode(label.trim().normalize('NFC').toLocaleLowerCase('pt-BR'))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');

export function defaultTracker(data = {}) {
  return {
    ...data,
    turn: { action: true, bonus: true, reaction: true, movement: 0, maxMovement: 0, ...data.turn },
    resources: data.resources || {},
    dice: { type: 'd8', current: 0, max: 0, ...data.dice },
    history: Object.values(data.history || {}),
  };
}

export function logPersonal(tracker, item) {
  tracker.history = [item, ...tracker.history].slice(0, 20);
}

export function recoverResources(tracker, recovery) {
  for (const resource of Object.values(tracker.resources)) {
    if (resource.recovery === recovery) resource.current = resource.max;
  }
}

export function reconcilePersonal(data, combat, person, eventId) {
  if (!combat.cycle || !combat.revision) return;
  const tracker = defaultTracker(data || {});
  const cursor = tracker.cursor;
  const start = person.turnStarts || 0;
  const round = combat.roundTick;
  const sameCycle = cursor?.cycle === combat.cycle;
  const newStart = sameCycle && start > cursor.start;
  const newRound = sameCycle && round > cursor.round;
  const prior = tracker.observed;
  if (prior && prior.revision > combat.revision) return;
  if (sameCycle && prior && prior.revision >= combat.revision && !newStart && !newRound) return;
  const effects = (person.effects || []).map(effect => effect.label);
  const sample = { revision: combat.revision, hp: person.hp || 0, tempHp: person.tempHp || 0, effects: JSON.stringify(effects) };
  const changes = [];
  if (sameCycle && prior && prior.revision < sample.revision) {
    const hpDelta = sample.hp - prior.hp;
    const tempDelta = sample.tempHp - prior.tempHp;
    if (hpDelta) changes.push(`${hpDelta > 0 ? '+' : '−'}${Math.abs(hpDelta)} PV`);
    if (tempDelta) changes.push(`${tempDelta > 0 ? '+' : '−'}${Math.abs(tempDelta)} PVt`);
    let oldEffects;
    try { oldEffects = JSON.parse(prior.effects || '[]'); }
    catch { oldEffects = []; }
    if (!Array.isArray(oldEffects)) oldEffects = [];
    for (const added of effects.filter(label => !oldEffects.includes(label))) changes.push('Condição recebida · ' + added);
    for (const removed of oldEffects.filter(label => !effects.includes(label))) changes.push('Condição encerrada · ' + removed);
  }
  if (sameCycle && prior && !changes.length && !newStart && !newRound) return;
  if (!sameCycle || newStart) {
    Object.assign(tracker.turn, { action: true, bonus: true, reaction: true, movement: tracker.turn.maxMovement });
    recoverResources(tracker, 'turn');
  }
  if (newRound) recoverResources(tracker, 'round');
  if (newStart || newRound) changes.push(newRound ? 'Recuperação de rodada' : 'Recuperação de turno');
  changes.forEach((label, index) => logPersonal(tracker, { id: `${eventId}-${index}`, round: combat.round, label }));
  tracker.cursor = { cycle: combat.cycle, start: sameCycle ? Math.max(start, cursor.start) : start, round: sameCycle ? Math.max(round, cursor.round) : round };
  if (!sameCycle || !prior || sample.revision > prior.revision) tracker.observed = sample;
  return tracker;
}
