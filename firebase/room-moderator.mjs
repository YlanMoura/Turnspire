import { escapeHtml } from './firebase-room.mjs';

export function initializeModerator(submit, editor) {
  const trigger = document.getElementById('openModerator');
  const dialog = document.getElementById('roomModerator');
  const target = document.getElementById('moderatorTarget');
  const other = document.getElementById('moderatorSwap');
  const list = document.getElementById('moderatorSubmissions');
  const status = document.getElementById('moderatorStatus');
  let combat = { combatants: [] };
  let staff = {};
  let entries = {};
  let allowed = false;
  let busy = false;
  let opened = false;

  function renderChoices() {
    const options = combat.combatants.map(person =>
      `<option value="${escapeHtml(person.id)}">${escapeHtml(person.name)} · ${person.initiative}</option>`
    ).join('');
    for (const select of [target, other]) {
      const selected = select.value;
      select.innerHTML = '<option value="">Selecione um combatente</option>' + options;
      select.value = combat.combatants.some(person => person.id === selected)
        ? selected : select === target ? combat.activeId || '' : '';
    }
  }

  function renderSubmissions() {
    list.innerHTML = Object.entries(entries).filter(([, entry]) => entry.status !== 'declined').map(([uid, entry]) => {
      const pending = entry.status === 'pending';
      const canInsert = !pending && !combat.combatants.some(person => person.id.endsWith('-' + entry.id));
      const actions = pending
        ? '<button class="room-action room-primary" type="button" data-mod="accept">Aceitar e inserir</button><button class="room-action" type="button" data-mod="decline">Pedir outro envio</button>'
        : canInsert ? '<button class="room-action" type="button" data-mod="insert">Inserir na fila</button>' : '';
      return `<article class="room-entry" data-player="${escapeHtml(uid)}">
        <div class="room-score">${entry.total}</div>
        <div><strong>${escapeHtml(entry.name)}</strong><small>${pending ? 'Pendente' : 'Aceita'}</small></div>
        ${actions ? `<div class="room-actions">${actions}</div>` : ''}
      </article>`;
    }).join('') || '<p class="room-message">Nenhum envio para revisar.</p>';
  }

  function renderButtons() {
    for (const control of dialog.querySelectorAll('[data-mod]')) {
      const action = control.dataset.mod;
      const requiresTarget = ['edit', 'remove', 'focus', 'swap'].includes(action);
      control.disabled = !allowed || busy || (requiresTarget && !target.value)
        || (action === 'edit' && !Object.hasOwn(staff, target.value))
        || (action === 'swap' && (!other.value || target.value === other.value))
        || (['next', 'prev', 'round', 'sort', 'clear'].includes(action) && !combat.combatants.length);
    }
    dialog.querySelector('[data-mod="toggle"]').textContent = opened ? 'Fechar envios' : 'Abrir envios';
  }

  trigger.addEventListener('click', () => { if (allowed) dialog.showModal(); });
  document.getElementById('closeRoomModerator').addEventListener('click', () => dialog.close());
  target.addEventListener('change', renderButtons);
  other.addEventListener('change', renderButtons);
  dialog.addEventListener('click', async event => {
    const control = event.target.closest('[data-mod]');
    if (!control || !allowed || busy) return;
    const action = control.dataset.mod;
    const person = combat.combatants.find(item => item.id === target.value);
    if (action === 'add') return editor.open({}, action);
    if (action === 'edit' && person) return editor.open({ ...person, ...staff[person.id] }, action, person.id);
    if (action === 'clear' && !confirm('Limpar todo o encontro atual?')) return;
    if (action === 'remove' && (!person || !confirm(`Retirar ${person.name} da iniciativa?`))) return;
    if (action === 'reset' && !confirm('Começar uma nova coleta e limpar os envios anteriores da sala?')) return;
    const player = control.closest('[data-player]')?.dataset.player;
    const payload = player ? { target: player, submission: entries[player].id } : {};
    if (['remove', 'focus', 'swap'].includes(action)) {
      if (!person) return;
      payload.target = person.id;
    }
    if (action === 'swap') payload.other = other.value;
    if (!await submit(action, payload)) status.textContent = 'A ação não foi enviada. Confira sua conexão.';
  });

  return {
    setRole(value) {
      allowed = value;
      trigger.hidden = !allowed;
      if (!allowed) {
        dialog.close();
        staff = {};
        entries = {};
        list.replaceChildren();
      }
      renderButtons();
    },
    updateCombat(value) {
      combat = value;
      renderChoices();
      if (allowed) renderSubmissions();
      renderButtons();
    },
    updateStaff(value) { staff = allowed ? value : {}; renderButtons(); },
    updateSubmissions(value) {
      if (!allowed) return;
      entries = value;
      renderSubmissions();
      renderButtons();
    },
    setCollection(value) { opened = value; renderButtons(); },
    setStatus(text, waiting) {
      status.textContent = text;
      busy = waiting;
      renderButtons();
    },
  };
}
