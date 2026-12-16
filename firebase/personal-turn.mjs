const preference = 'turnspire.turnSound';

export function personalTurnState(combat, person) {
  const current = combat.combatants.find(item => item.id === combat.activeId);
  if (!current || !person) return { current, kind: '', text: '' };
  const active = combat.combatants.indexOf(current);
  const mine = combat.combatants.findIndex(item => item.id === person.id);
  if (mine < 0) return { current, kind: '', text: '' };
  const remaining = (mine - active + combat.combatants.length) % combat.combatants.length;
  if (!remaining) return { current, kind: 'current', text: 'É o seu turno.' };
  if (remaining === 1) return { current, kind: 'next', text: 'Prepare-se! Você é o próximo.' };
  return { current, kind: 'waiting', text: `Faltam ${remaining} turnos para você.` };
}

export function initializePersonalTurn(submit) {
  const panel = document.getElementById('personalTurn');
  const message = document.getElementById('personalTurnMessage');
  const compact = document.getElementById('personalTurnCompact');
  const mobile = document.getElementById('personalTurnNav');
  const end = document.getElementById('endPersonalTurn');
  let audio;
  let last = null;
  let highestTurn = 0;
  let ready = null;
  let ending = '';
  let busy = false;
  let savedSound = localStorage.getItem(preference) === 'true';

  async function soundEnabled(enabled) {
    savedSound = enabled;
    localStorage.setItem(preference, String(enabled));
    if (!enabled || !window.AudioContext) return;
    audio ??= new AudioContext();
    await audio.resume().catch(() => {});
  }
  if (savedSound) {
    const unlock = () => { if (savedSound) void soundEnabled(true); };
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
  }

  function play(kind) {
    if (!savedSound || audio?.state !== 'running') return;
    const note = audio.createOscillator();
    const level = audio.createGain();
    const time = audio.currentTime;
    note.frequency.value = kind === 'current' ? 660 : 440;
    level.gain.setValueAtTime(.07, time);
    level.gain.exponentialRampToValueAtTime(.001, time + .19);
    note.connect(level).connect(audio.destination);
    note.start(time);
    note.stop(time + .2);
  }

  end.addEventListener('click', async () => {
    if (!ready || end.disabled) return;
    const { submission, cursor } = ready;
    ending = cursor;
    busy = true;
    end.disabled = true;
    const accepted = await submit('self', { target: submission, endTurn: cursor }, null, true);
    busy = false;
    if (!accepted && ready?.cursor === cursor) {
      ending = '';
      end.disabled = false;
      message.textContent = 'O turno mudou ou o mestre não confirmou o avanço.';
    }
  });

  return {
    get sound() { return savedSound; },
    soundEnabled,
    render(combat, person, allowed, waiting) {
      const state = personalTurnState(combat, person);
      const key = person?.id || '';
      const starts = person?.turnStarts || 0;
      const sameEncounter = last?.key === key && last.cycle === combat.cycle;
      if (!sameEncounter) highestTurn = 0;
      const nowRelevant = state.kind === 'next' || state.kind === 'current';
      const entered = state.kind !== last?.kind || (state.kind === 'current' && starts > last.starts);
      if (sameEncounter && combat.turn > highestTurn && nowRelevant && entered) play(state.kind);
      highestTurn = Math.max(highestTurn, combat.turn);
      // A change of combatant caused by initiative edits does not sound an alert.
      if (!last || combat.cursor !== last.cursor || last.key !== key) {
        last = { key, cycle: combat.cycle, cursor: combat.cursor, starts, kind: state.kind };
      }
      panel.hidden = !state.kind;
      panel.dataset.turn = state.kind;
      if (message.textContent !== state.text) message.textContent = state.text;
      compact.hidden = !state.current;
      compact.textContent = state.kind === 'current' ? 'Seu turno' : state.current ? `Em turno: ${state.current.name}` : '';
      mobile.hidden = compact.hidden;
      mobile.textContent = compact.textContent;
      ready = person && allowed && state.kind === 'current' ? { submission: person.submission, cursor: combat.cursor } : null;
      end.hidden = !ready;
      end.disabled = !ready?.cursor || waiting || busy || combat.cursor === ending;
    },
  };
}
