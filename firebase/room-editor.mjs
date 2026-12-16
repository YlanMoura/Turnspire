import { escapeHtml } from './firebase-room.mjs';
import { changeCombatHp, conditionKey as key, setCombatCondition } from './combat-actions.mjs';
import { conditionDisplay } from './condition-display.mjs';

export function initializeRoomEditor(container, { conditions, healthModes, typeLabels, imageOptimizer, combatLife, onLifePreview, describeCondition }, submit) {
  const dialog = container instanceof HTMLDialogElement ? container : null;
  const form = document.getElementById('roomCombatantFields').content.firstElementChild.cloneNode(true);
  const prefix = dialog ? '' : 'my-';
  if (!dialog) {
    const copy = id => document.getElementById(id).content.cloneNode(true);
    form.querySelector('.room-portrait-field').replaceWith(copy('playerPortrait'));
    const hpFields = form.querySelector('.room-hp-fields');
    hpFields.before(copy('playerLifeMeter'));
    hpFields.append(copy('playerTempHpField'));
    const initiativeRow = form.elements.initiative.closest('.field-row');
    initiativeRow.classList.add('player-initiative-row');
    initiativeRow.append(copy('playerArmorField'));
    form.querySelector('#roomEffects').after(copy('playerConditionInfo'));
    for (const element of form.querySelectorAll('[id]')) element.id = prefix + element.id;
    for (const label of form.querySelectorAll('label[for]')) label.htmlFor = prefix + label.htmlFor;
    for (const element of form.querySelectorAll('[data-staff-field]')) element.hidden = true;
    form.hidden = true;
  }
  container.append(form);
  const control = id => form.querySelector('#' + prefix + id);
  const message = control('roomEditorMessage');
  const preview = control('roomTokenPreview');
  const initials = control('roomTokenInitials');
  const choosePortrait = control('roomChoosePortrait');
  const portraitPlaceholder = control('roomPortraitPlaceholder');
  const portraitOverlay = control('roomPortraitOverlay');
  const removePortrait = control('roomRemovePortrait');
  const imageInfo = control('roomTokenInfo');
  const lifeMeter = control('roomLifeMeter');
  const lifeValue = control('roomLifeValue');
  const tempSummary = control('roomTempSummary');
  const tempValue = control('roomTempValue');
  const tempOverflow = control('roomTempOverflow');
  const lifeAmount = control('roomLifeAmount');
  const damage = control('roomDamage');
  const heal = control('roomHeal');
  const lifeFeedback = control('roomLifeFeedback');
  const buttons = control('roomConditions');
  const effects = control('roomEffects');
  const effectPicker = control('roomEffectPicker');
  const effectCount = control('roomEffectCount');
  const effectInfo = control('roomConditionInfo');
  const effectTip = control('roomConditionTip');
  const editEffect = control('roomEditEffect');
  const save = control('roomSaveCombatant');
  const fields = form.elements;
  const effectColor = '#f1bd62';
  const formatHp = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });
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
  let canSave = false;
  let quickPending = false;
  let optimisticLife = null;
  let lifeRefreshTimer;
  let feedbackTimer;
  let inspected = -1;
  let pinned = false;
  let presentedEffects = '';

  function effectPresentation() {
    return JSON.stringify(draftEffects.map(effect => {
      const info = describeCondition?.(effect.label);
      return [info?.icon, info?.badge];
    }));
  }

  function inspectEffect(index, pin = false) {
    inspected = index;
    pinned = pin;
    const effect = draftEffects[index];
    effectInfo.hidden = !effect;
    editEffect.hidden = !effect || !pin;
    if (effect) {
      const description = describeCondition?.(effect.label)?.summary || conditionDisplay(key(effect.label)).description;
      effectTip.innerHTML = `<strong>${escapeHtml(effect.label)}</strong><span>${escapeHtml(description)}</span>`;
    }
    for (const button of effects.querySelectorAll('[data-inspect]')) {
      const selected = Number(button.dataset.inspect) === inspected;
      button.setAttribute('aria-expanded', selected);
      if (selected) button.setAttribute('aria-describedby', effectTip.id);
      else button.removeAttribute('aria-describedby');
    }
  }

  function renderEffects() {
    buttons.innerHTML = conditions.map(label => {
      const active = draftEffects.some(effect => key(effect.label) === key(label));
      return `<button type="button" class="condition-button room-action" data-condition="${escapeHtml(label)}" aria-pressed="${active}">${escapeHtml(label)}</button>`;
    }).join('');
    if (dialog) {
      effects.innerHTML = draftEffects.map((effect, index) =>
        `<button type="button" class="effect-chip" style="--chip-color:${effect.color}" data-remove="${index}" aria-label="Remover ${escapeHtml(effect.label)}">${escapeHtml(effect.label)} ×</button>`
      ).join('');
      effects.hidden = draftEffects.length === 0;
    } else {
      effects.innerHTML = draftEffects.map((effect, index) => {
        const label = escapeHtml(effect.label);
        const info = describeCondition?.(effect.label);
        const { icon } = conditionDisplay(key(effect.label), info?.icon);
        return `<span class="player-condition-chip" style="--condition-color:${effect.color}">
          <button type="button" data-inspect="${index}" aria-label="${label}">${icon}<span>${label}${info?.badge ? ` · ${esc(info.badge)}` : ''}</span></button>
          <button type="button" data-remove="${index}" aria-label="Remover ${label}">×</button>
        </span>`;
      }).join('') || '<span class="player-conditions-empty">Sem condições ativas</span>';
      effects.hidden = false;
      presentedEffects = effectPresentation();
      inspectEffect(-1);
    }
    effectCount.textContent = draftEffects.length === 0 ? 'Nenhuma ativa'
      : draftEffects.length === 1 ? '1 ativa' : `${draftEffects.length} ativas`;
    renderSave();
  }

  function renderImage() {
    preview.hidden = !token;
    if (dialog) {
      initials.hidden = Boolean(token);
      initials.textContent = fields.name.value.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase() || '?';
    } else {
      portraitPlaceholder.hidden = Boolean(token);
      portraitOverlay.hidden = !token;
      choosePortrait.setAttribute('aria-label', token ? 'Alterar retrato' : 'Adicionar retrato');
    }
    removePortrait.hidden = !token;
    if (!token) preview.removeAttribute('src');
    else if (preview.getAttribute('src') !== token) preview.src = token;
  }

  function renderLife() {
    const life = combatLife(optimisticLife || {
      hp: fields.hp.valueAsNumber, hpMax: fields.hpMax.valueAsNumber, tempHp: fields.tempHp.valueAsNumber,
    });
    const { current, max, temp, percent, tempPercent, overflow, tone, label, tempLabel } = life;
    lifeMeter.style.setProperty('--life-percent', `${percent}%`);
    lifeMeter.style.setProperty('--temp-percent', `${tempPercent}%`);
    lifeMeter.dataset.health = tone;
    lifeValue.textContent = label;
    tempSummary.hidden = temp === 0;
    tempValue.textContent = tempLabel;
    tempOverflow.hidden = overflow === 0;
    tempOverflow.textContent = `+${formatHp.format(overflow)} acima da barra`;
    const preview = { hp: current, hpMax: max, tempHp: temp };
    onLifePreview(original && !sameLife(preview, original.fields) ? preview : null);
    if (!max) {
      for (const attribute of ['role', 'aria-label', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) {
        lifeMeter.removeAttribute(attribute);
      }
      return;
    }
    lifeMeter.setAttribute('role', 'meter');
    lifeMeter.setAttribute('aria-label', 'Pontos de vida');
    lifeMeter.setAttribute('aria-valuemax', max);
    lifeMeter.setAttribute('aria-valuenow', Math.min(current, max));
    lifeMeter.setAttribute('aria-valuetext', lifeValue.textContent + (temp ? `, ${temp} temporários` : ''));
  }

  function renderSave() {
    save.disabled = !canSave || processing || waiting || quickPending;
    if (dialog) return;
    const quantity = quickQuantity();
    const valid = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 999999;
    const unavailable = !canSave || waiting || quickPending || Boolean(optimisticLife?.awaiting) || !valid;
    heal.disabled = unavailable || !original?.fields.hpMax;
    damage.disabled = unavailable || !(original?.fields.hpMax || original?.fields.tempHp);
    for (const field of [fields.hp, fields.hpMax, fields.tempHp]) {
      field.readOnly = quickPending && Boolean(optimisticLife);
    }
    const blockConditions = canSave && (waiting || quickPending);
    for (const button of [...buttons.children, ...effects.querySelectorAll('[data-remove]'), control('roomAddEffect')]) {
      button.disabled = blockConditions;
    }
  }

  function quickQuantity() {
    if (lifeAmount.validity.badInput) return NaN;
    return lifeAmount.value === '' ? 1 : lifeAmount.valueAsNumber;
  }

  function sameLife(first, second) {
    return first.hp === second.hp && first.hpMax === second.hpMax && first.tempHp === second.tempHp;
  }

  async function applyQuickHp(direction) {
    if ((direction < 0 ? damage : heal).disabled) return;
    const saved = original.fields;
    const draft = formValues();
    const hasLifeDraft = !sameLife(draft, saved);
    const validDraft = fields.hp.validity.valid && fields.hpMax.validity.valid && fields.tempHp.validity.valid
      && (!draft.hpMax || draft.hp <= draft.hpMax);
    const delta = direction * quickQuantity();
    const preview = changeCombatHp(saved, delta);
    if (!preview) return;
    quickPending = true;
    clearTimeout(lifeRefreshTimer);
    const draftPreview = hasLifeDraft && validDraft ? changeCombatHp(draft, delta) : null;
    optimisticLife = draftPreview ? { ...draftPreview, hpMax: draft.hpMax } : { ...preview, hpMax: saved.hpMax };
    clearTimeout(feedbackTimer);
    lifeFeedback.textContent = 'Sincronizando…';
    renderLife();
    renderSave();
    const submittedTarget = target;
    const receipt = await submit('self', { target, hpDelta: delta }, null, true);
    if (target !== submittedTarget) return;
    quickPending = false;
    optimisticLife = null;
    if (Number.isSafeInteger(receipt?.amount)) {
      const amount = receipt.amount;
      lifeAmount.value = '';
      lifeFeedback.textContent = amount ? (direction < 0 ? `${amount} de dano aplicado.` : `${amount} PV recuperados.`)
        : (direction < 0 ? 'Sem PV para perder.' : 'PV já estão no máximo.');
      if (amount && draftPreview) {
        const updatedDraft = changeCombatHp(draft, direction * amount);
        fields.hp.value = updatedDraft.hp;
        fields.tempHp.value = updatedDraft.tempHp;
        if (!sameLife(formValues(), original.fields)) lifeFeedback.textContent += ' O rascunho de PV ainda deve ser salvo.';
      } else if (amount && !hasLifeDraft && sameLife(saved, original.fields)) {
        const confirmedPreview = changeCombatHp(saved, direction * amount);
        optimisticLife = { ...confirmedPreview, hpMax: saved.hpMax, awaiting: saved };
        lifeRefreshTimer = setTimeout(() => {
          optimisticLife = null;
          renderLife();
          renderSave();
        }, 2500);
      }
      feedbackTimer = setTimeout(() => { lifeFeedback.textContent = ''; }, 4000);
    } else if (receipt) {
      lifeFeedback.textContent = 'O mestre precisa recarregar a página para aplicar dano e cura.';
    } else lifeFeedback.textContent = 'Sem confirmação do mestre. Confira os PV antes de repetir.';
    renderLife();
    renderSave();
  }

  async function changeCondition(label, color, active) {
    if (canSave && (waiting || quickPending)) return;
    const change = { label, color, active };
    const before = draftEffects;
    const updated = setCombatCondition(before, change);
    if (!updated) {
      message.textContent = 'O personagem já tem 32 condições.';
      return;
    }
    draftEffects = updated;
    renderEffects();
    if (!canSave) return;
    quickPending = true;
    renderSave();
    const submittedTarget = target;
    const receipt = await submit('self', { target, conditionChange: change }, null, true);
    if (target !== submittedTarget) return;
    quickPending = false;
    if (!receipt) {
      draftEffects = [...draftEffects.filter(effect => key(effect.label) !== key(label)),
        ...before.filter(effect => key(effect.label) === key(label))];
      renderEffects();
      message.textContent = 'Condição sem confirmação. Confira a lista antes de repetir.';
    } else message.textContent = active ? 'Condição atualizada.' : 'Condição removida.';
    renderSave();
  }

  buttons.addEventListener('click', event => {
    const button = event.target.closest('[data-condition]');
    if (!button) return;
    const label = button.dataset.condition;
    if (!dialog) {
      const active = !draftEffects.some(effect => key(effect.label) === key(label));
      void changeCondition(label, effectColor, active);
      effectPicker.querySelector('summary').focus();
      return;
    }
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
    if (!dialog) {
      const effect = draftEffects[Number(button.dataset.remove)];
      if (effect) void changeCondition(effect.label, effect.color, false);
      effectPicker.querySelector('summary').focus();
      return;
    }
    draftEffects.splice(Number(button.dataset.remove), 1);
    renderEffects();
    const fallback = effectPicker.open ? fields.customEffect : effectPicker.querySelector('summary');
    (effects.children[Number(button.dataset.remove)] ?? fallback).focus();
  });

  function addEffect() {
    const label = fields.customEffect.value.trim();
    if (!label) return;
    if (!dialog) {
      if (canSave && (quickPending || waiting)) return;
      void changeCondition(label, fields.effectColor.value, true);
      fields.customEffect.value = '';
      fields.customEffect.focus();
      return;
    }
    if (draftEffects.length >= 32) {
      message.textContent = 'O personagem já tem 32 condições.';
      return;
    }
    draftEffects.push({ label, color: fields.effectColor.value });
    fields.customEffect.value = '';
    renderEffects();
    fields.customEffect.focus();
  }

  control('roomAddEffect').addEventListener('click', addEffect);
  fields.customEffect.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addEffect();
    }
  });

  if (dialog) fields.name.addEventListener('input', renderImage);
  else {
    fields.hp.addEventListener('input', renderLife);
    fields.hpMax.addEventListener('input', renderLife);
    fields.tempHp.addEventListener('input', renderLife);
    lifeAmount.addEventListener('input', renderSave);
    lifeAmount.addEventListener('keydown', event => {
      if (event.key === 'Enter') event.preventDefault();
    });
    damage.addEventListener('click', () => void applyQuickHp(-1));
    heal.addEventListener('click', () => void applyQuickHp(1));
    effects.addEventListener('pointerover', event => {
      const button = event.target.closest('[data-inspect]');
      if (button && event.pointerType === 'mouse' && !pinned) inspectEffect(Number(button.dataset.inspect));
    });
    effects.closest('.room-effect-section').addEventListener('pointerleave', () => {
      if (!pinned && !effects.querySelector('[data-inspect]:focus-visible')) inspectEffect(-1);
    });
    effects.addEventListener('focusin', event => {
      const button = event.target.closest('[data-inspect]:focus-visible');
      if (button) inspectEffect(Number(button.dataset.inspect));
    });
    effects.addEventListener('focusout', () => {
      if (!pinned) inspectEffect(-1);
    });
    effects.addEventListener('click', event => {
      const button = event.target.closest('[data-inspect]');
      if (!button) return;
      const index = Number(button.dataset.inspect);
      inspectEffect(pinned && inspected === index ? -1 : index, !(pinned && inspected === index));
    });
    effects.addEventListener('keydown', event => {
      if (event.key === 'Escape') inspectEffect(-1);
    });
    editEffect.addEventListener('click', () => {
      const effect = draftEffects[inspected];
      if (!effect) return;
      effectPicker.open = true;
      fields.customEffect.value = effect.label;
      fields.effectColor.value = effect.color;
      fields.effectColor.focus();
    });
  }
  choosePortrait.addEventListener('click', () => fields.portrait.click());
  fields.portrait.addEventListener('change', async () => {
    const file = fields.portrait.files?.[0];
    if (!file) return;
    const request = ++upload;
    processing = true;
    renderSave();
    imageInfo.textContent = dialog ? 'Otimizando imagem…' : 'Preparando retrato…';
    try {
      const optimized = await imageOptimizer.optimize(file);
      const data = await imageOptimizer.asDataURL(optimized.blob);
      if (request !== upload) return;
      token = data;
      renderImage();
      imageInfo.textContent = dialog ? imageOptimizer.sizeLabel(optimized) : '';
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

  removePortrait.addEventListener('click', () => {
    upload++;
    processing = false;
    fields.portrait.value = '';
    token = '';
    renderImage();
    renderSave();
    imageInfo.textContent = '';
    if (!dialog) choosePortrait.focus();
  });

  function reset() {
    upload++;
    processing = false;
    form.reset();
    original = null;
    draftEffects = [];
    effects.replaceChildren();
    effects.hidden = true;
    effectPicker.open = Boolean(dialog);
    token = '';
    target = '';
    canSave = false;
    if (!dialog) {
      quickPending = false;
      optimisticLife = null;
      clearTimeout(lifeRefreshTimer);
      clearTimeout(feedbackTimer);
      lifeFeedback.textContent = '';
      inspectEffect(-1);
    }
    renderSave();
    renderImage();
  }
  if (dialog) {
    dialog.querySelector('#closeRoomEditor').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', reset);
  }

  function formValues() {
    return {
      name: fields.name.value.trim(),
      initiative: fields.initiative.valueAsNumber,
      hp: fields.hp.valueAsNumber || 0,
      hpMax: fields.hpMax.valueAsNumber || 0,
      healthStatus: fields.healthStatus.value,
      token,
      ...(dialog ? { type: fields.type.value, notes: fields.notes.value.trim() } : {
        armorClass: fields.armorClass.value === '' ? -1 : fields.armorClass.valueAsNumber,
        tempHp: fields.tempHp.valueAsNumber || 0,
      }),
    };
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!original || !canSave || processing || waiting || quickPending) return;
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
    if (JSON.stringify(draftEffects) !== JSON.stringify(original.effects)) {
      if (draftEffects.length) patch.effects = draftEffects;
      else patch.clearEffects = true;
    }
    if (!Object.keys(patch).length) {
      if (dialog) dialog.close();
      else message.textContent = 'Tudo atualizado.';
      return;
    }
    message.textContent = 'Enviando…';
    const submittedTarget = target;
    if (!await submit(kind, { ...(kind === 'add' ? {} : { target }), ...patch }, values)) {
      if (target === submittedTarget && (!dialog || dialog.open)) {
        message.textContent = 'Confira a conexão e tente novamente quando a ação anterior terminar.';
      }
      return;
    }
    if (dialog?.open) dialog.close();
    else if (!dialog && target === submittedTarget) message.textContent = 'Alterações enviadas.';
  });

  function difference(from, against) {
    const remaining = [...against];
    return from.filter(effect => {
      const index = remaining.findIndex(item => item.label === effect.label && item.color === effect.color);
      if (index === -1) return true;
      remaining.splice(index, 1);
      return false;
    });
  }

  function sync(person) {
    const next = {
      name: person.name ?? '',
      initiative: person.initiative ?? 10,
      hp: person.hp ?? 0,
      hpMax: person.hpMax || 0,
      healthStatus: Object.hasOwn(healthModes, person.healthMode) ? person.healthMode : 'healthy',
      token: person.token || '',
      ...(dialog ? { type: person.type ?? 'player', notes: person.notes ?? '' } : {
        armorClass: person.armorClass ?? -1, tempHp: person.tempHp ?? 0,
      }),
    };
    const current = formValues();
    for (const [field, value] of Object.entries(next)) {
      if (original && (value === original.fields[field] || current[field] !== original.fields[field])) continue;
      if (field === 'token') {
        if (!processing) token = value;
      } else {
        const blank = (field === 'hpMax' && !value) || (field === 'hp' && person.hp == null)
          || (field === 'armorClass' && value === -1);
        fields[field].value = blank ? '' : value;
      }
    }
    const nextEffects = (person.effects ?? []).map(({ label, color }) => ({ label, color }));
    if (!original || JSON.stringify(nextEffects) !== JSON.stringify(original.effects)) {
      if (original) {
        const removed = difference(original.effects, draftEffects);
        const added = difference(difference(draftEffects, original.effects), difference(nextEffects, original.effects));
        draftEffects = [...difference(nextEffects, removed), ...added];
      } else draftEffects = nextEffects;
      renderEffects();
    }
    if (!dialog && presentedEffects !== effectPresentation()) renderEffects();
    original = { fields: next, effects: nextEffects };
    if (optimisticLife?.awaiting && !sameLife(next, optimisticLife.awaiting)) {
      clearTimeout(lifeRefreshTimer);
      optimisticLife = null;
    }
    renderImage();
    if (!dialog) renderLife();
  }

  function open(person, action, id) {
    reset();
    kind = action;
    target = id;
    dialog.querySelector('#roomEditorTitle').textContent = action === 'add' ? 'Adicionar combatente' : 'Editar combatente';
    canSave = true;
    imageInfo.textContent = 'PNG, JPEG ou WebP';
    message.textContent = '';
    sync(person);
    renderSave();
    if (!dialog.open) dialog.showModal();
    fields.name.focus();
  }

  return {
    open,
    showCharacter(person, editable) {
      if (!person) {
        if (!form.hidden) reset();
        form.hidden = true;
        onLifePreview(null);
        return;
      }
      if (target !== person.submission) {
        reset();
        target = person.submission;
        kind = 'self';
        imageInfo.textContent = '';
        message.textContent = '';
      }
      form.hidden = false;
      canSave = editable;
      sync(person);
      renderSave();
    },
    setWaiting(value) { waiting = value; renderSave(); },
    checkAccess(moderator, combatants) {
      if (!dialog.open) return;
      if (!moderator || (kind === 'edit' && !combatants.some(item => item.id === target))) dialog.close();
    },
  };
}
