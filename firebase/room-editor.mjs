import { escapeHtml } from './firebase-room.mjs';

export function initializeRoomEditor({ conditions, healthModes, typeLabels, imageOptimizer }, submit) {
  const dialog = document.getElementById('roomEditor');
  const form = dialog.querySelector('form');
  const title = document.getElementById('roomEditorTitle');
  const message = document.getElementById('roomEditorMessage');
  const preview = document.getElementById('roomTokenPreview');
  const imageInfo = document.getElementById('roomTokenInfo');
  const buttons = document.getElementById('roomConditions');
  const effects = document.getElementById('roomEffects');
  const save = document.getElementById('roomSaveCombatant');
  const fields = form.elements;
  const key = label => label.normalize('NFC').toLocaleLowerCase('pt-BR');
  const effectColor = '#f1bd62';
  const options = labels => Object.entries(labels).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
  fields.healthStatus.innerHTML = options(healthModes);
  fields.type.innerHTML = options(typeLabels);
  let target = '';
  let kind = '';
  let original = null;
  let draftEffects = [];
  let token = '';
  let upload = 0;
  let processing = false;
  let waiting = false;

  function renderEffects() {
    buttons.innerHTML = conditions.map(label => {
      const active = draftEffects.some(effect => key(effect.label) === key(label));
      return `<button type="button" class="condition-button room-action" data-condition="${escapeHtml(label)}" aria-pressed="${active}">${escapeHtml(label)}</button>`;
    }).join('');
    effects.innerHTML = draftEffects.map((effect, index) =>
      `<button type="button" class="effect-chip" style="--chip-color:${effect.color}" data-remove="${index}" aria-label="Remover ${escapeHtml(effect.label)}">${escapeHtml(effect.label)} ×</button>`
    ).join('');
  }

  function renderImage() {
    preview.hidden = !token;
    if (token) preview.src = token;
    else preview.removeAttribute('src');
  }

  function renderSave() {
    save.disabled = processing || waiting;
  }

  buttons.addEventListener('click', event => {
    const button = event.target.closest('[data-condition]');
    if (!button) return;
    const label = button.dataset.condition;
    const previous = draftEffects.length;
    draftEffects = draftEffects.filter(effect => key(effect.label) !== key(label));
    if (draftEffects.length === previous) {
      if (draftEffects.length >= 32) {
        message.textContent = 'O personagem já tem 32 condições.';
        return;
      }
      draftEffects.push({ label, color: effectColor });
    }
    renderEffects();
    [...buttons.children].find(item => item.dataset.condition === label)?.focus();
  });

  effects.addEventListener('click', event => {
    const button = event.target.closest('[data-remove]');
    if (!button) return;
    draftEffects.splice(Number(button.dataset.remove), 1);
    renderEffects();
    (effects.children[Number(button.dataset.remove)] ?? fields.customEffect).focus();
  });

  function addEffect() {
    const label = fields.customEffect.value.trim();
    if (!label) return;
    if (draftEffects.length >= 32) {
      message.textContent = 'O personagem já tem 32 condições.';
      return;
    }
    draftEffects.push({ label, color: fields.effectColor.value });
    fields.customEffect.value = '';
    renderEffects();
    fields.customEffect.focus();
  }

  document.getElementById('roomAddEffect').addEventListener('click', addEffect);
  fields.customEffect.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addEffect();
    }
  });

  fields.portrait.addEventListener('change', async () => {
    const file = fields.portrait.files?.[0];
    if (!file) return;
    const request = ++upload;
    processing = true;
    renderSave();
    imageInfo.textContent = 'Otimizando imagem…';
    try {
      const optimized = await imageOptimizer.optimize(file);
      const data = await imageOptimizer.asDataURL(optimized.blob);
      if (request !== upload) return;
      token = data;
      renderImage();
      imageInfo.textContent = imageOptimizer.sizeLabel(optimized);
    } catch (error) {
      if (request === upload) imageInfo.textContent = error.message;
    } finally {
      if (request === upload) {
        fields.portrait.value = '';
        processing = false;
        renderSave();
      }
    }
  });

  document.getElementById('roomRemovePortrait').addEventListener('click', () => {
    upload++;
    processing = false;
    fields.portrait.value = '';
    token = '';
    renderImage();
    renderSave();
    imageInfo.textContent = '';
  });

  document.getElementById('closeRoomEditor').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    upload++;
    processing = false;
    form.reset();
    original = null;
    draftEffects = [];
    effects.replaceChildren();
    token = '';
    renderImage();
  });

  function formValues() {
    return {
      name: fields.name.value.trim(),
      initiative: fields.initiative.valueAsNumber,
      hp: fields.hp.valueAsNumber || 0,
      hpMax: fields.hpMax.valueAsNumber || 0,
      healthStatus: fields.healthStatus.value,
      token,
      ...(kind === 'self' ? {} : { type: fields.type.value, notes: fields.notes.value.trim() }),
    };
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!original || processing || waiting) return;
    const values = formValues();
    if (!values.name) {
      message.textContent = 'Informe o nome do combatente.';
      return;
    }
    if (values.hpMax && values.hp > values.hpMax) {
      message.textContent = 'Os PV atuais precisam ser menores ou iguais aos PV máximos.';
      return;
    }
    if (kind === 'self' && values.hp && !values.hpMax) {
      message.textContent = 'Informe também o máximo de PV.';
      return;
    }
    const patch = kind === 'add' ? values : Object.fromEntries(
      Object.entries(values).filter(([field, value]) => value !== original.fields[field])
    );
    if (JSON.stringify(draftEffects) !== original.effects) {
      if (draftEffects.length) patch.effects = draftEffects;
      else patch.clearEffects = true;
    }
    if (!Object.keys(patch).length) {
      dialog.close();
      return;
    }
    message.textContent = 'Enviando…';
    if (!await submit(kind, { ...(kind === 'add' ? {} : { target }), ...patch }, values)) {
      if (dialog.open) message.textContent = 'Confira a conexão e tente novamente quando a ação anterior terminar.';
      return;
    }
    if (dialog.open) dialog.close();
  });

  function open(person, action, id) {
    kind = action;
    target = id;
    title.textContent = action === 'self' ? 'Meu personagem' : action === 'add' ? 'Adicionar combatente' : 'Editar combatente';
    for (const field of form.querySelectorAll('[data-staff-field]')) field.hidden = action === 'self';
    fields.name.value = person.name ?? '';
    fields.initiative.value = person.initiative ?? 10;
    fields.hp.value = person.hp ?? '';
    fields.hpMax.value = person.hpMax || '';
    fields.healthStatus.value = healthModes[person.healthMode] ? person.healthMode : 'healthy';
    fields.type.value = person.type ?? 'player';
    fields.notes.value = person.notes ?? '';
    draftEffects = (person.effects ?? []).map(({ label, color }) => ({ label, color }));
    token = person.token || '';
    original = { fields: formValues(), effects: JSON.stringify(draftEffects) };
    renderEffects();
    renderImage();
    imageInfo.textContent = 'PNG, JPEG ou WebP';
    message.textContent = '';
    if (!dialog.open) dialog.showModal();
    fields.name.focus();
  }

  return {
    open,
    setWaiting(value) { waiting = value; renderSave(); },
    checkAccess(person, moderator, combatants) {
      if (!dialog.open) return;
      if (kind === 'self' ? !person || person.submission !== target
        : !moderator || (kind === 'edit' && !combatants.some(item => item.id === target))) dialog.close();
    },
  };
}
