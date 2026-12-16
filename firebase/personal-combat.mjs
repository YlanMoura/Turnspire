import { child, onValue, ref, runTransaction, set } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { db, escapeHtml as esc, newId } from './firebase-room.mjs';
import { conditionDisplay } from './condition-display.mjs';
import {
  recoveryLabels, displayLabels, iconLabels, iconSymbols, dieTypes, roundDurationLabels,
  clampResource, resourceList, privateConditionKey, defaultTracker, logPersonal, recoverResources, reconcilePersonal,
} from './personal-model.mjs';

const options = rows => Object.entries(rows).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
const controlMarkup = `
  <button class="room-action personal-heroic" id="heroicInspiration" type="button" aria-pressed="false"><span aria-hidden="true">✦</span> Inspiração Heroica</button>
  <section id="personalConcentration" class="personal-concentration" hidden>
    <strong>◇ Concentração</strong><div id="personalConcentrationName"></div>
    <button class="room-action" type="button" data-personal="end-concentration">Encerrar concentração</button>
  </section>
  <p id="companionStatus" class="room-message companion-status" role="status"></p>
  <details data-personal-section="actions"><summary>Ações e deslocamento</summary>
    <div class="personal-action-grid" id="personalActions"></div>
    <div class="personal-fields">
      <label>Máx. (m)<input id="personalMoveMax" type="number" min="0" max="1000" step=".1" value="0"></label>
      <label>Disponível (m)<input id="personalMove" type="number" min="0" max="1000" step=".1" value="0"></label>
    </div>
    <progress id="personalMoveProgress" aria-label="Deslocamento disponível"></progress>
    <div class="room-actions"><button class="room-action" type="button" data-personal="move-down" aria-label="Consumir 1,5 m">−1,5 m</button><button class="room-action" type="button" data-personal="move-up" aria-label="Recuperar 1,5 m">+1,5 m</button></div>
  </details>
  <details data-personal-section="resources"><summary>Meus recursos</summary>
    <div id="personalResources"></div>
    <button class="room-action" type="button" data-personal="new-resource">+ Recurso</button>
    <form id="personalResourceForm" hidden>
      <label>Nome<input name="label" maxlength="32" required></label>
      <div class="personal-fields">
        <label>Atual<input name="current" type="number" min="0" max="999" required></label>
        <label>Máximo<input name="max" type="number" min="1" max="999" required></label>
      </div>
      <div class="personal-fields">
        <label>Ícone<select name="icon">${options(iconLabels)}</select></label>
        <label>Cor<input name="color" type="color" value="#d3a8ff"></label>
      </div>
      <label>Recuperação<select name="recovery">${options(recoveryLabels)}</select></label>
      <label>Apresentação<select name="display">${options(displayLabels)}</select></label>
      <label>Descrição<textarea name="description" maxlength="300" rows="2"></textarea></label>
      <div class="room-actions"><button class="room-action room-primary" type="submit">Salvar recurso</button><button class="room-action" type="button" data-personal="cancel-resource">Cancelar</button></div>
    </form>
  </details>
  <details data-personal-section="timing"><summary>Duração e concentração</summary>
    <form id="personalConditionForm">
      <label>Condição ou magia<input name="label" list="personalConditionNames" maxlength="24" required></label>
      <datalist id="personalConditionNames"></datalist>
      <div class="personal-fields">
        <label>Intensidade<input name="intensity" type="number" min="0" max="999" value="0"></label>
        <label>Cor<input name="color" type="color" value="#9a6cff"></label>
      </div>
      <label>Ícone<select name="icon">${options({ ...iconLabels, '': 'Padrão da condição' })}</select></label>
      <label>Duração<select name="mode">${options(roundDurationLabels)}</select></label>
      <label id="personalDurationRounds" hidden>Rodadas<input name="rounds" type="number" min="1" max="999" value="1"></label>
      <label id="personalDurationTarget" hidden>Combatente<select name="untilTarget"></select></label>
      <label>Descrição privada<textarea name="description" rows="2" maxlength="300"></textarea></label>
      <label>Origem privada<input name="source" maxlength="80"></label>
      <label>Observação privada<textarea name="note" rows="2" maxlength="300"></textarea></label>
      <label class="personal-check"><input name="concentration" type="checkbox"> Exige concentração</label>
      <button class="room-action room-primary" type="submit">Salvar efeito</button>
    </form>
  </details>
  <details data-personal-section="history"><summary>Histórico</summary><div id="personalHistory"></div></details>
  <details data-personal-section="notes"><summary>Anotações pessoais</summary>
    <textarea id="personalNotes" aria-label="Anotações pessoais privadas" maxlength="4000" rows="5" placeholder="Estratégias, descobertas e lembretes"></textarea>
    <p id="personalNotesStatus" role="status"></p>
  </details>
  <details data-personal-section="rests"><summary>Dados de Vida e descansos</summary>
    <div class="personal-fields personal-dice">
      <label>Dado<select id="personalDieType">${options(Object.fromEntries(dieTypes.map(die => [die, die])))}</select></label>
      <label>Máx.<input id="personalDieMax" type="number" min="0" max="99"></label>
      <label>Atual<input id="personalDieCurrent" type="number" min="0" max="99"></label>
    </div>
    <div id="personalDiceSummary" class="personal-dice-summary"></div>
    <div class="room-actions">
      <button class="room-action" type="button" data-personal="short">Descanso curto</button>
      <button class="room-action" type="button" data-personal="long">Descanso longo</button>
    </div>
    <form id="personalRestForm" hidden>
      <p id="personalRestPreview"></p>
      <label>Dados após o descanso<input name="dice" type="number" min="0" max="99" required></label>
      <div class="room-actions"><button type="submit" class="room-action room-primary">Confirmar</button><button class="room-action" type="button" data-personal="cancel-rest">Cancelar</button></div>
    </form>
  </details>
  <details data-personal-section="settings"><summary>Configurações</summary>
    <label class="personal-check"><input id="personalSound" type="checkbox"> Som para próximo turno e meu turno</label>
  </details>`;

export function initializePersonalCombat(roomId, uid, { submit, turnUi }) {
  const pane = document.getElementById('personalCombat');
  pane.innerHTML = controlMarkup;
  const item = id => pane.querySelector('#' + id);
  const status = item('companionStatus');
  const notes = item('personalNotes');
  const notesStatus = item('personalNotesStatus');
  const resourceForm = item('personalResourceForm');
  const conditionForm = item('personalConditionForm');
  const restForm = item('personalRestForm');
  const movement = item('personalMove');
  const maxMovement = item('personalMoveMax');
  const dieType = item('personalDieType');
  const dieCurrent = item('personalDieCurrent');
  const dieMax = item('personalDieMax');
  const inspiration = item('heroicInspiration');
  document.getElementById('myCharacterEditor').before(inspiration);
  inspiration.hidden = true;
  const preference = 'turnspire.companion.sections';
  let person;
  let combat;
  let personal;
  let heroic;
  let detach;
  let detachHeroic;
  let tracker = defaultTracker();
  let loaded = false;
  let refreshingKey = '';
  let noticesSample;
  let noteTimer;
  let noteWrite;
  let editingSlot;
  let editingOriginal;
  let restKind;
  let conditionBusy = false;
  let privateConditions = {};
  let sections = {};
  try { sections = JSON.parse(localStorage.getItem(preference)) || {}; }
  catch { /* Preferences can be recreated. */ }

  for (const details of pane.querySelectorAll('details[data-personal-section]')) {
    const key = details.dataset.personalSection;
    details.open = sections[key] === true;
    details.addEventListener('toggle', () => {
      sections[key] = details.open;
      localStorage.setItem(preference, JSON.stringify(sections));
    });
  }
  item('personalSound').checked = turnUi.sound;
  item('personalSound').addEventListener('change', event => void turnUi.soundEnabled(event.target.checked));

  function labelStatus(text) { status.textContent = text; }
  function saveNotes() {
    clearTimeout(noteTimer);
    if (!noteWrite) return;
    const { destination, value } = noteWrite;
    noteWrite = null;
    set(destination, value || null).then(() => {
      if (notes.value === value && !noteWrite) notesStatus.textContent = 'Anotações salvas.';
    }).catch(() => {
      notesStatus.textContent = 'Anotações sem confirmação. Edite o texto para tentar de novo.';
    });
  }
  notes.addEventListener('input', () => {
    if (!personal) return;
    noteWrite = { destination: child(personal, 'notes'), value: notes.value };
    notesStatus.textContent = 'Salvando…';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(saveNotes, 600);
  });
  notes.addEventListener('blur', saveNotes);
  window.addEventListener('pagehide', saveNotes);

  async function mutate(change, success = '') {
    if (!loaded || !personal) return false;
    const trackerRef = child(personal, 'tracker');
    const id = newId();
    const round = combat.round;
    try {
      const transaction = await runTransaction(trackerRef, previous => {
        if (!previous && tracker.cursor) return; // Wait for the existing tracker to load.
        const next = defaultTracker(previous || {});
        const applied = change(next, label => logPersonal(next, { id, round, ...label }));
        if (applied === false) return;
        return next;
      });
      if (transaction.committed && success) labelStatus(success);
      return transaction.committed;
    } catch {
      labelStatus('Sem confirmação do Firebase. Confira os valores e tente novamente.');
      return false;
    }
  }

  function statusLabel(effect) {
    if (effect.duration != null) return effect.duration === 1 ? '1 rodada restante' : `${effect.duration} rodadas restantes`;
    const target = combat?.combatants.find(actor => actor.id === effect.untilTarget);
    if (target && ['start', 'end'].includes(effect.mode)) {
      return `Até o ${effect.mode === 'start' ? 'início' : 'fim'} do turno de ${target.name}`;
    }
    return effect.mode ? roundDurationLabels[effect.mode] : '';
  }

  function updateEffects() {
    const current = person?.effects || [];
    const focus = current.find(effect => effect.concentration);
    item('personalConcentration').hidden = !focus;
    item('personalConcentrationName').textContent = focus ? [focus.label, statusLabel(focus)].filter(Boolean).join(' · ') : '';
    item('personalConditionNames').innerHTML = current.map(effect => `<option value="${esc(effect.label)}"></option>`).join('');
    const select = conditionForm.elements.untilTarget;
    const selected = select.value;
    const nextOptions = combat.combatants.map(actor => `<option value="${esc(actor.id)}">${esc(actor.name)}</option>`).join('');
    if (select.innerHTML !== nextOptions) {
      select.innerHTML = nextOptions;
      select.value = combat.combatants.some(actor => actor.id === selected) ? selected : person.id;
    }
  }

  function renderResource(item) {
    const { current, max, display, color } = item;
    if (display === 'number') return '';
    if ((display === 'dots' || display === 'segments') && max <= 12) {
      return `<span class="personal-pips ${display}" aria-hidden="true">${Array.from({ length: max }, (_, index) => `<i ${index < current ? 'data-full' : ''}></i>`).join('')}</span>`;
    }
    return `<progress max="${max}" value="${current}" style="accent-color:${color}" aria-label="${esc(item.name)}"></progress>`;
  }

  function setControl(control, value) {
    if (document.activeElement !== control) control.value = value;
  }

  function render() {
    const { turn, dice, history } = tracker;
    const focus = document.activeElement;
    const focusedResource = focus?.closest('[data-resource]')?.dataset.resource;
    const focusedAction = focus?.dataset.personal;
    const focusedAvailability = focus?.dataset.available;
    item('personalActions').innerHTML = Object.entries({ action: 'Ação', bonus: 'Ação bônus', reaction: 'Reação' })
      .map(([key, label]) => `<button class="room-action" data-available="${key}" type="button" aria-pressed="${turn[key]}">${label}<small>${turn[key] ? 'Disponível' : 'Usada'}</small></button>`).join('');
    setControl(movement, turn.movement / 10);
    setControl(maxMovement, turn.maxMovement / 10);
    item('personalMoveProgress').max = turn.maxMovement || 1;
    item('personalMoveProgress').value = turn.movement;
    setControl(dieType, dice.type);
    setControl(dieCurrent, dice.current);
    setControl(dieMax, dice.max);
    item('personalDiceSummary').innerHTML = dice.max
      ? `<span>${dice.current}/${dice.max} ${dice.type} disponíveis</span>${renderResource({ ...dice, name: 'Dados de Vida', display: 'dots', color: '#e8bf77' })}`
      : '';
    inspiration.setAttribute('aria-pressed', inspiration.dataset.active === 'true');
    item('personalResources').innerHTML = resourceList(tracker).map(([slot, resource]) => `
      <article class="personal-resource" data-resource="${slot}" style="--resource-color:${resource.color}">
        <div><strong>${esc(iconSymbols[resource.icon] || '')} ${esc(resource.name)}</strong>
          <small>${recoveryLabels[resource.recovery]}${resource.description ? ' · ' + esc(resource.description) : ''}</small>
          ${renderResource(resource)}
        </div>
        <div class="personal-resource-quantity">
          <button type="button" class="room-action" data-personal="resource-down" aria-label="Gastar ${esc(resource.name)}" ${resource.current === 0 ? 'disabled' : ''}>−</button>
          <b>${resource.current}/${resource.max}</b>
          <button type="button" class="room-action" data-personal="resource-up" aria-label="Recuperar ${esc(resource.name)}" ${resource.current === resource.max ? 'disabled' : ''}>+</button>
        </div>
        <div class="room-actions">
          <button type="button" class="room-action" data-personal="edit-resource">Editar</button>
          <button type="button" class="room-action" data-personal="resource-earlier" aria-label="Subir ${esc(resource.name)}">↑</button>
          <button type="button" class="room-action" data-personal="resource-later" aria-label="Descer ${esc(resource.name)}">↓</button>
          <button type="button" class="room-action" data-personal="delete-resource">Excluir</button>
        </div>
      </article>`).join('') || '<p class="room-message">Nenhum recurso cadastrado.</p>';
    if (focusedResource && focusedAction) pane.querySelector(`[data-resource="${focusedResource}"] [data-personal="${focusedAction}"]`)?.focus({ preventScroll: true });
    if (focusedAvailability) pane.querySelector(`[data-available="${focusedAvailability}"]`)?.focus({ preventScroll: true });
    item('personalHistory').innerHTML = history.map((entry, index) => {
      const available = index === 0 && entry.slot && tracker.resources[entry.slot]?.current === entry.after;
      return `<div class="personal-history-row"><small>Rodada ${entry.round}</small><span>${esc(entry.label)}</span>
        ${available ? `<button class="room-action" data-personal="undo-resource" data-event="${esc(entry.id)}" type="button">Desfazer</button>`
          : `<small>${entry.slot ? 'Há ações posteriores no histórico.' : 'Este registro não pode ser revertido sem afetar outros valores.'}</small>`}</div>`;
    }).join('') || '<p class="room-message">Nenhuma alteração registrada.</p>';
  }

  function updateNoteState(snapshot) {
    const data = snapshot.val() || {};
    tracker = defaultTracker(data.tracker);
    privateConditions = data.conditionNotes || {};
    loaded = true;
    if (!noteWrite && document.activeElement !== notes) notes.value = data.notes || '';
    render();
    syncTracker();
  }

  function syncTracker() {
    if (!loaded || !combat.cycle || !person) return;
    const signature = JSON.stringify([combat.cycle, combat.roundTick, person.turnStarts, person.hp, person.tempHp,
      (person.effects || []).map(effect => effect.label)]);
    if (signature === refreshingKey) return;
    refreshingKey = signature;
    const snapshot = combat;
    const actor = person;
    const id = newId();
    runTransaction(child(personal, 'tracker'), previous => reconcilePersonal(previous, snapshot, actor, id))
      .catch(() => { refreshingKey = ''; labelStatus('Não foi possível sincronizar os recursos pessoais.'); });
  }

  function bind(actor) {
    saveNotes();
    detach?.();
    detachHeroic?.();
    loaded = false;
    refreshingKey = '';
    tracker = defaultTracker();
    privateConditions = {};
    noticesSample = null;
    notes.value = '';
    notesStatus.textContent = '';
    labelStatus('');
    resourceForm.hidden = true;
    restForm.hidden = true;
    conditionForm.reset();
    conditionFields();
    pane.hidden = !actor;
    inspiration.hidden = !actor;
    if (!actor) { personal = null; heroic = null; return; }
    personal = ref(db, `personalCombat/${roomId}/${uid}/${actor.submission}`);
    heroic = ref(db, `roomInspiration/${roomId}/${uid}/${actor.submission}`);
    detach = onValue(personal, updateNoteState, () => labelStatus('Recursos pessoais indisponíveis.'));
    detachHeroic = onValue(heroic, snapshot => {
      inspiration.dataset.active = String(snapshot.val() === true);
      inspiration.setAttribute('aria-pressed', inspiration.dataset.active);
    }, () => labelStatus('Inspiração indisponível.'));
  }

  inspiration.addEventListener('click', async () => {
    if (!heroic || inspiration.disabled) return;
    inspiration.disabled = true;
    try { await runTransaction(heroic, current => current !== true); }
    catch { labelStatus('Não foi possível atualizar a inspiração.'); }
    finally { inspiration.disabled = false; }
  });

  for (const [control, field] of [[movement, 'movement'], [maxMovement, 'maxMovement']]) {
    control.addEventListener('change', () => {
      if (!control.validity.valid) return;
      const value = clampResource(control.valueAsNumber * 10, 10000);
      void mutate(next => {
        next.turn[field] = field === 'movement' ? Math.min(value, next.turn.maxMovement) : value;
        next.turn.movement = Math.min(next.turn.movement, next.turn.maxMovement);
      });
    });
  }

  for (const [control, field] of [[dieType, 'type'], [dieMax, 'max'], [dieCurrent, 'current']]) {
    control.addEventListener('change', () => {
      if (!control.validity.valid) return;
      const value = field === 'type' ? control.value : clampResource(control.valueAsNumber, 99);
      void mutate(next => {
        next.dice[field] = value;
        next.dice.current = Math.min(next.dice.current, next.dice.max);
      });
    });
  }

  function showResource(slot) {
    editingSlot = slot;
    const current = tracker.resources[slot] || { name: '', current: 1, max: 1, recovery: 'manual', display: 'dots', icon: '', color: '#d3a8ff', description: '' };
    editingOriginal = { ...current };
    resourceForm.reset();
    for (const field of ['current', 'max', 'recovery', 'display', 'icon', 'color', 'description']) resourceForm.elements[field].value = current[field] ?? '';
    resourceForm.elements.label.value = current.name;
    resourceForm.hidden = false;
    resourceForm.elements.label.focus();
  }

  resourceForm.addEventListener('submit', async event => {
    event.preventDefault();
    const saveResource = resourceForm.querySelector('[type=submit]');
    if (saveResource.disabled) return;
    const data = new FormData(resourceForm);
    const name = data.get('label').trim();
    if (!name) return;
    const max = clampResource(data.get('max'), 999);
    const resource = { name, max, current: clampResource(data.get('current'), max) };
    for (const key of ['color', 'icon', 'recovery', 'display', 'description']) resource[key] = data.get(key);
    const original = editingOriginal;
    const editedSlot = editingSlot;
    saveResource.disabled = true;
    try {
      if (await mutate((next, log) => {
        const slot = editedSlot || Array.from({ length: 24 }, (_, index) => 'r' + index).find(key => !next.resources[key]);
        if (!slot || (editedSlot && !next.resources[slot])) return false;
        const slots = resourceList(next);
        if (!editedSlot) slots.forEach(([, saved], index) => { saved.order = index; });
        const previous = next.resources[slot];
        const patch = previous ? Object.fromEntries(Object.entries(resource).filter(([key, value]) => value !== original[key])) : resource;
        const updated = { ...previous, ...patch, order: previous?.order ?? slots.length };
        updated.current = Math.min(updated.current, updated.max);
        if (!updated.icon) delete updated.icon;
        if (!updated.description) delete updated.description;
        next.resources[slot] = updated;
        log({ label: (editedSlot ? 'Recurso editado · ' : 'Recurso cadastrado · ') + name });
      }, 'Recurso salvo.')) resourceForm.hidden = true;
    } finally {
      saveResource.disabled = false;
    }
  });

  function modifyResource(slot, action) {
    if (action === 'delete-resource' && !confirm('Excluir este recurso?')) return;
    void mutate((next, log) => {
      const resource = next.resources[slot];
      if (!resource) return false;
      if (action === 'delete-resource') {
        delete next.resources[slot];
        log({ label: 'Recurso excluído · ' + resource.name });
        return;
      }
      if (action === 'resource-earlier' || action === 'resource-later') {
        const slots = resourceList(next);
        const index = slots.findIndex(([key]) => key === slot);
        const peer = index + (action === 'resource-earlier' ? -1 : 1);
        if (!slots[peer]) return false;
        [slots[index], slots[peer]] = [slots[peer], slots[index]];
        slots.forEach(([, entry], order) => { entry.order = order; });
        return;
      }
      const before = resource.current;
      const direction = action === 'resource-up' ? 1 : -1;
      const after = clampResource(before + direction, resource.max);
      if (before === after) return false;
      resource.current = after;
      log({ slot, before, after, label: (direction > 0 ? '+1 · ' : '−1 · ') + resource.name });
    });
  }

  function showRest(kind) {
    restKind = kind;
    const labels = resourceList(tracker).filter(([, resource]) => resource.recovery === kind && resource.current < resource.max)
      .map(([, resource]) => `${resource.name} ${resource.current} → ${resource.max}`);
    item('personalRestPreview').textContent = labels.join(' · ') || 'Nenhum recurso precisa de recuperação neste descanso.';
    restForm.elements.dice.value = tracker.dice.current;
    restForm.elements.dice.max = tracker.dice.max;
    restForm.hidden = false;
    restForm.elements.dice.focus();
  }

  restForm.addEventListener('submit', async event => {
    event.preventDefault();
    const kind = restKind;
    const dice = restForm.elements.dice.valueAsNumber;
    if (await mutate((next, log) => {
      recoverResources(next, kind);
      next.dice.current = clampResource(dice, next.dice.max);
      log({ label: recoveryLabels[kind] });
    }, 'Descanso registrado.')) restForm.hidden = true;
  });

  function conditionFields() {
    const mode = conditionForm.elements.mode.value;
    item('personalDurationRounds').hidden = mode !== 'round';
    item('personalDurationTarget').hidden = mode !== 'start' && mode !== 'end';
  }
  conditionForm.elements.mode.addEventListener('change', conditionFields);
  conditionForm.elements.label.addEventListener('change', () => {
    const fields = conditionForm.elements;
    const key = privateConditionKey(fields.label.value);
    const effect = person?.effects?.find(row => privateConditionKey(row.label) === key);
    if (!effect) return;
    const saved = privateConditions[key] || {};
    for (const name of ['source', 'description', 'note']) fields[name].value = saved[name] || '';
    fields.color.value = effect?.color || '#9a6cff';
    fields.intensity.value = effect?.intensity || 0;
    fields.icon.value = effect?.icon || '';
    fields.mode.value = effect?.mode || 'indefinite';
    fields.rounds.value = effect?.duration || 1;
    fields.concentration.checked = effect?.concentration === true;
    if (effect?.untilTarget) fields.untilTarget.value = effect.untilTarget;
    conditionFields();
  });

  async function saveEffect(change, details) {
    if (conditionBusy || !person) return;
    const actor = person;
    if (change.concentration && actor.effects?.some(effect => effect.concentration && privateConditionKey(effect.label) !== privateConditionKey(change.label))
      && !confirm('Substituir a concentração ativa?')) return;
    conditionBusy = true;
    const button = conditionForm.querySelector('[type=submit]');
    button.disabled = true;
    try {
      if (!await submit('self', { target: actor.submission, conditionChange: change }, null, true)) {
        labelStatus('O mestre não confirmou a alteração da condição.');
        return;
      }
      if (details) await set(ref(db, `personalCombat/${roomId}/${uid}/${actor.submission}/conditionNotes/${privateConditionKey(change.label)}`), details);
      labelStatus(change.active ? 'Efeito salvo.' : 'Concentração encerrada.');
    } catch { labelStatus('A condição foi atualizada. As notas privadas aguardam uma nova tentativa.'); }
    finally { conditionBusy = false; button.disabled = false; }
  }

  conditionForm.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(conditionForm);
    const label = data.get('label').trim();
    if (!label) return;
    const mode = data.get('mode');
    const change = { label, mode, color: data.get('color'), active: true, intensity: clampResource(data.get('intensity'), 999), concentration: data.has('concentration') };
    if (data.get('icon')) change.icon = data.get('icon');
    if (mode === 'round') change.rounds = clampResource(data.get('rounds'), 999);
    if (mode === 'start' || mode === 'end') change.untilTarget = data.get('untilTarget');
    const details = Object.fromEntries(['description', 'source', 'note'].map(key => [key, data.get(key).trim()]).filter(([, value]) => value));
    void saveEffect(change, details);
  });

  pane.addEventListener('click', event => {
    const availability = event.target.closest('[data-available]')?.dataset.available;
    if (availability) {
      void mutate((next, log) => {
        next.turn[availability] = !next.turn[availability];
        const resource = { action: 'Ação', bonus: 'Ação bônus', reaction: 'Reação' }[availability];
        log({ label: resource + (next.turn[availability] ? ' · Disponível' : ' · Usada') });
      });
      return;
    }
    const button = event.target.closest('[data-personal]');
    if (!button) return;
    const action = button.dataset.personal;
    const slot = button.closest('[data-resource]')?.dataset.resource;
    if (action === 'new-resource') return showResource('');
    if (action === 'edit-resource') return showResource(slot);
    if (action === 'cancel-resource') { resourceForm.hidden = true; return; }
    if (slot) return modifyResource(slot, action);
    if (action === 'short' || action === 'long') return showRest(action);
    if (action === 'cancel-rest') { restForm.hidden = true; return; }
    if (action === 'move-down' || action === 'move-up') {
      void mutate((next, log) => {
        const previous = next.turn.movement;
        next.turn.movement = clampResource(previous + (action === 'move-up' ? 15 : -15), next.turn.maxMovement);
        const difference = next.turn.movement - previous;
        if (!difference) return false;
        log({ label: `${difference > 0 ? '+' : '−'}${(Math.abs(difference) / 10).toLocaleString('pt-BR')} m de deslocamento` });
      });
    }
    if (action === 'undo-resource') {
      void mutate((next, log) => {
        const entry = next.history[0];
        const resource = next.resources[entry?.slot];
        if (entry?.id !== button.dataset.event || resource?.current !== entry.after || entry.before > resource.max) return false;
        resource.current = entry.before;
        log({ label: 'Desfeito · ' + resource.name });
      }, 'Alteração desfeita.').then(ok => { if (!ok) labelStatus('O recurso mudou desde essa ação.'); });
    }
    if (action === 'end-concentration') {
      const effect = person.effects?.find(entry => entry.concentration);
      if (effect) void saveEffect({ label: effect.label, color: effect.color, active: false });
    }
  });

  return {
    conditionInfo(label) {
      const effect = person?.effects?.find(entry => privateConditionKey(entry.label) === privateConditionKey(label));
      const privateInfo = privateConditions[privateConditionKey(label)] || {};
      return {
        icon: effect?.icon,
        badge: effect?.duration ?? (effect?.intensity || ''),
        summary: [privateInfo.description || conditionDisplay(label.toLocaleLowerCase('pt-BR')).description,
          effect && statusLabel(effect), effect?.intensity ? `Nível ${effect.intensity}` : '',
          privateInfo.source ? 'Origem · ' + privateInfo.source : '', privateInfo.note].filter(Boolean).join(' · '),
      };
    },
    update(nextPerson, nextCombat) {
      const previousId = person?.submission;
      person = nextPerson;
      combat = nextCombat;
      if (previousId !== person?.submission) bind(person);
      if (!person) return;
      updateEffects();
      const effects = person.effects || [];
      const labels = effects.map(effect => effect.label);
      if (noticesSample && combat.revision > noticesSample.revision) {
        const damage = (person.hp || 0) < noticesSample.hp || (person.tempHp || 0) < noticesSample.temp;
        if (damage && effects.some(effect => effect.concentration)) labelStatus('Você perdeu PV. Lembre-se de verificar a concentração.');
        const expired = noticesSample.effects.filter(effect => ['round','start','end'].includes(effect.mode) && !labels.includes(effect.label));
        if (expired.length) labelStatus('Efeito com duração encerrada · ' + expired.map(effect => effect.label).join(', '));
      }
      noticesSample = { revision: combat.revision, hp: person.hp || 0, temp: person.tempHp || 0, effects };
      syncTracker();
    },
  };
}
