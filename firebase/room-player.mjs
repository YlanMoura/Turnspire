import { onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { onValue, ref, serverTimestamp, set } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { auth, db, describeRoll, escapeHtml, newId } from './firebase-room.mjs';
import { readPublicCombat } from './combat-public.mjs';

export function initializePlayer(onCombat) {
  const roomId = location.hash.slice(1);
  const roomStatus = document.getElementById('playerRoomStatus');
  const openInitiative = document.getElementById('openPlayerInitiative');
  const dialog = document.getElementById('playerInitiative');
  const message = document.getElementById('playerMessage');
  const form = document.getElementById('playerForm');
  const nameInput = document.getElementById('characterName');
  const bonus = document.getElementById('bonus');
  const advantage = document.getElementById('advantage');
  const manualTotal = document.getElementById('manualTotal');
  const submit = document.getElementById('submitInitiative');
  const receipt = document.getElementById('playerReceipt');
  let open = false;
  let connecting = true;
  let entry = null;
  let entryRef = null;
  let sending = false;
  let unavailable = false;

  function render() {
    form.hidden = !open || (entry !== null && entry.status !== 'declined');
    submit.disabled = sending;
    openInitiative.disabled = connecting || unavailable;
    openInitiative.textContent = entry ? 'Minha iniciativa' : 'Enviar iniciativa';
    roomStatus.textContent = unavailable ? 'Convite indisponível' : connecting ? 'Conectando à sala…' : 'Sala conectada';
    receipt.hidden = !entry;
    if (entry) {
      const status = { pending: 'Aguardando o mestre', accepted: 'Aceita pelo mestre', declined: 'O mestre pediu outro envio' }[entry.status];
      receipt.innerHTML = `<strong>${escapeHtml(entry.name)} <span>${entry.total}</span></strong><small>${describeRoll(entry)}</small><p>${status}</p>`;
    } else {
      receipt.textContent = '';
    }
    if (unavailable) message.textContent = 'Esse convite está indisponível. Peça o link atual ao mestre.';
    else if (!connecting) message.textContent = open ? 'Role no Turnspire ou envie o total que você já tirou.' : 'Envios fechados. Aguarde o mestre abrir a coleta.';
  }

  openInitiative.addEventListener('click', () => dialog.showModal());
  document.getElementById('closePlayerInitiative').addEventListener('click', () => dialog.close());
  window.addEventListener('hashchange', () => location.reload());

  function rollD20() {
    const sample = new Uint32Array(1);
    do crypto.getRandomValues(sample);
    while (sample[0] >= 4294967280);
    return sample[0] % 20 + 1;
  }

  form.addEventListener('change', () => {
    const manual = form.elements.mode.value === 'manual';
    document.getElementById('manualFields').hidden = !manual;
    document.getElementById('rollFields').hidden = manual;
    manualTotal.disabled = !manual;
    bonus.disabled = manual;
    advantage.disabled = manual;
    submit.textContent = manual ? 'Enviar iniciativa' : 'Rolar e enviar';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name || !open || !entryRef || sending) return;
    const manual = form.elements.mode.value === 'manual';
    const mode = manual ? 'manual' : advantage.checked ? 'advantage' : 'normal';
    const die1 = manual ? 0 : rollD20();
    const die2 = mode === 'advantage' ? rollD20() : 0;
    const modifier = manual ? 0 : bonus.valueAsNumber;
    const total = manual ? manualTotal.valueAsNumber : Math.max(die1, die2) + modifier;
    sending = true;
    render();
    try {
      await set(entryRef, {
        id: newId(), name, mode, die1, die2, bonus: modifier, total,
        status: 'pending', timestamp: serverTimestamp(),
      });
    } catch {
      message.textContent = 'O envio não foi aceito. Confira se a coleta ainda está aberta e tente novamente.';
    } finally {
      sending = false;
      submit.disabled = false;
    }
  });

  function openRoom(user) {
    entryRef = ref(db, `rooms/${roomId}/submissions/${user.uid}`);
    onValue(entryRef, snapshot => {
      entry = snapshot.val();
      if (!nameInput.value && entry?.name) nameInput.value = entry.name;
      render();
    });
    onValue(ref(db, `combatPublic/${roomId}`), snapshot => onCombat(readPublicCombat(snapshot.val())), () => {
      onCombat(readPublicCombat(null));
    });
    onValue(ref(db, `rooms/${roomId}/open`), snapshot => {
      open = snapshot.val() === true;
      connecting = false;
      render();
    }, () => {
      open = false;
      connecting = false;
      unavailable = true;
      onCombat(readPublicCombat(null));
      render();
    });
  }

  if (!/^[a-f0-9]{32}$/.test(roomId)) {
    roomStatus.textContent = 'Abra o convite enviado pelo mestre.';
    message.textContent = 'Abra o link de convite que o mestre enviou.';
  } else {
    const stop = onAuthStateChanged(auth, async user => {
      stop();
      try {
        const player = user?.isAnonymous ? user : (await signInAnonymously(auth)).user;
        openRoom(player);
      } catch {
        roomStatus.textContent = 'Não foi possível entrar. Recarregue a página.';
        message.textContent = 'Não foi possível entrar na sala. Recarregue a página para tentar de novo.';
      }
    });
  }
}
