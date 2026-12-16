import { onAuthStateChanged, signInAnonymously } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { onValue, ref, serverTimestamp, set, update } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { auth, db, describeRoll, escapeHtml, newId } from './firebase-room.mjs';
import { readPublicCombat, roomCombatantKey } from './combat-public.mjs';
import { initializeRoomEditor } from './room-editor.mjs';
import { initializeModerator } from './room-moderator.mjs';
import { watchPlayerSession } from './room-session.mjs';
import { initializePlayerAccount } from './player-account.mjs';
import { playerNick } from './player-identity.mjs';
import { initializePersonalCombat } from './personal-combat.mjs';
import { initializePersonalTurn } from './personal-turn.mjs';

export function initializePlayer(onCombat, editorOptions, onLifePreview, onOwnCombatant) {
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
  const openMyCombatant = document.getElementById('openMyCombatant');
  const characterCard = document.getElementById('myCharacter');
  const characterStatus = document.getElementById('myCharacterStatus');
  let open = false;
  let connecting = true;
  let entry = null;
  let entryRef = null;
  let sending = false;
  let unavailable = false;
  let connected = false;
  let session = null;
  let profileRef = null;
  let profile = {};
  let profileLoaded = false;
  let profileSeeded = false;
  let nameEdited = false;
  let bonusEdited = false;
  let actionReceipt = null;
  let expiration;
  let actionMessage = '';
  let sendingAction = false;
  let confirmation;
  let combat = readPublicCombat(null);
  let previousCharacters = {};
  let canModerate = false;
  let allowEndTurn = false;
  let companion;
  let stopStaff;
  let stopEntries;
  const waitingAction = () => sendingAction || (
    ['pending', 'processing'].includes(actionReceipt?.status) && Date.now() - actionReceipt.time < 120_000
  );

  function saveProfile(changes) {
    if (!profileRef) return;
    return update(profileRef, changes).catch(() => {
      actionMessage = 'Não foi possível salvar as preferências da conta.';
      render();
    });
  }

  function rememberCharacter({ name, hpMax, token, armorClass }) {
    if (!profileRef) return;
    const max = hpMax || null;
    const portrait = token?.startsWith('data:image/webp;base64,') ? token : null;
    const saved = profile.character || {};
    const ca = Number.isSafeInteger(armorClass) && armorClass >= 0 ? armorClass : null;
    if (name !== saved.name || max !== (saved.hpMax || null) || portrait !== (saved.token || null) || ca !== (saved.armorClass ?? null)) {
      saveProfile({ 'character/name': name, 'character/hpMax': max, 'character/token': portrait, 'character/armorClass': ca });
    }
  }

  async function sendAction(kind, fields, values, immediate = false) {
    if (!connected || unavailable || !session || waitingAction() || (kind !== 'self' && !canModerate)) return false;
    sendingAction = true;
    actionMessage = 'Enviando alteração…';
    render();
    const id = newId();
    let timer;
    try {
      if (immediate) {
        const receipt = new Promise(resolve => {
          confirmation = { id, resolve, expectsLife: Object.hasOwn(fields, 'hpDelta') };
          timer = setTimeout(() => resolve(false), 120_000);
        });
        const sent = session.send(kind, fields, id, true);
        return await Promise.race([sent.then(() => receipt), receipt]);
      }
      await session.send(kind, fields, id);
      if (kind === 'self' && values) rememberCharacter(values);
      return true;
    } catch {
      actionMessage = 'Alteração não enviada.';
      return false;
    } finally {
      clearTimeout(timer);
      if (confirmation?.id === id) confirmation = null;
      sendingAction = false;
      render();
    }
  }

  const turnUi = initializePersonalTurn(sendAction);
  const editor = initializeRoomEditor(document.getElementById('roomEditor'), editorOptions, sendAction);
  const characterEditor = initializeRoomEditor(document.getElementById('myCharacterEditor'), {
    ...editorOptions,
    describeCondition: label => companion?.conditionInfo(label),
    onLifePreview(life) {
      const person = ownCombatant();
      onLifePreview(life && person ? { id: person.id, ...life } : null);
    },
  }, sendAction);
  const moderation = initializeModerator(sendAction, editor);

  function ownCombatant() {
    if (unavailable) return null;
    const submissions = Object.keys(previousCharacters);
    if (entry?.status === 'accepted') submissions.unshift(entry.id);
    for (const submission of submissions) {
      const bound = previousCharacters[submission];
      if (typeof bound !== 'string') continue;
      const id = roomCombatantKey(bound);
      const person = combat.combatants.find(item => item.id === id && item.type === 'player');
      if (person) return { ...person, submission };
    }
    return null;
  }

  openMyCombatant.addEventListener('click', () => {
    document.querySelector('#playerNavigation [data-player-section="personagem"]')?.click();
    characterCard.scrollIntoView({ block: 'nearest' });
    document.getElementById('myCharacterHeading').focus({ preventScroll: true });
  });

  function render() {
    form.hidden = !open || (entry !== null && entry.status !== 'declined');
    submit.disabled = sending;
    openInitiative.disabled = connecting || unavailable;
    openInitiative.textContent = entry ? 'Minha iniciativa' : 'Enviar iniciativa';
    roomStatus.textContent = unavailable ? 'Convite indisponível'
      : connecting ? 'Conectando à sala…' : !connected ? 'Reconectando à sala…' : actionMessage || 'Sala conectada';
    const person = ownCombatant();
    onOwnCombatant(person?.id || null);
    turnUi.render(combat, person, allowEndTurn, waitingAction() || !connected);
    companion?.update(person, combat);
    if (person && profileLoaded && !profileSeeded) {
      profileSeeded = true;
      if (!profile.character?.name) rememberCharacter(person);
    }
    const preparing = !person && !unavailable && ['pending', 'accepted'].includes(entry?.status);
    const saved = profile.character?.name === entry?.name ? profile.character : null;
    const draft = preparing ? {
      submission: entry.id, name: entry.name, initiative: entry.total,
      hp: saved?.hpMax, hpMax: saved?.hpMax, token: saved?.token, armorClass: saved?.armorClass,
      healthMode: saved?.hpMax ? 'auto' : 'healthy',
    } : null;
    characterStatus.textContent = unavailable ? 'Convite indisponível.'
      : person ? 'Edite seu personagem na sala.'
      : preparing ? 'Prepare seu personagem. Você pode salvar assim que o mestre inserir sua iniciativa.'
      : connecting ? 'Conectando à sala…'
      : open ? 'Envie sua iniciativa para vincular seu personagem.'
      : 'Aguardando o mestre abrir os envios.';
    openInitiative.hidden = Boolean(person && entry?.status === 'accepted');
    characterEditor.showCharacter(person || draft, Boolean(person));
    characterEditor.setWaiting(waitingAction() || !connected);
    editor.checkAccess(canModerate, combat.combatants);
    editor.setWaiting(waitingAction() || !connected);
    moderation.setCollection(open);
    moderation.setStatus(actionMessage, waitingAction() || !connected);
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
  nameInput.addEventListener('input', () => { nameEdited = true; });
  bonus.addEventListener('input', () => { bonusEdited = true; });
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
      const changes = {};
      if (name !== profile.character?.name) changes.character = { name };
      if (!manual && profile.bonus !== modifier) changes.bonus = modifier;
      if (profileRef && Object.keys(changes).length) await saveProfile(changes);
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
    companion = initializePersonalCombat(roomId, user.uid, { submit: sendAction, turnUi });
    onValue(ref(db, `rooms/${roomId}/allowEndTurn`), snapshot => {
      allowEndTurn = snapshot.val() === true;
      render();
    }, () => { allowEndTurn = false; render(); });
    entryRef = ref(db, `rooms/${roomId}/submissions/${user.uid}`);
    onValue(entryRef, snapshot => {
      entry = snapshot.val();
      if (!nameInput.value && entry?.name) nameInput.value = entry.name;
      render();
    });
    onValue(ref(db, `rooms/${roomId}/characters/${user.uid}`), snapshot => {
      previousCharacters = snapshot.val() || {};
      render();
    }, () => {
      previousCharacters = {};
      render();
    });
    function receiveCombat(snapshot) {
      combat = readPublicCombat(snapshot);
      onCombat(combat);
      moderation.updateCombat(combat);
      render();
    }
    onValue(ref(db, `combatPublic/${roomId}`), snapshot => receiveCombat(snapshot.val()), () => {
      receiveCombat(null);
    });
    function setRole(value) {
      if (canModerate === value) return;
      canModerate = value;
      moderation.setRole(value);
      stopStaff?.();
      stopEntries?.();
      if (value) {
        stopStaff = onValue(ref(db, `roomStaff/${roomId}`), snapshot => moderation.updateStaff(snapshot.val() || {}), () => moderation.updateStaff({}));
        stopEntries = onValue(ref(db, `rooms/${roomId}/submissions`), snapshot => moderation.updateSubmissions(snapshot.val() || {}), () => moderation.updateSubmissions({}));
      }
      render();
    }
    session = watchPlayerSession(roomId, user.uid, {
      onRole: setRole,
      onConnection(value) { connected = value; render(); },
      onReceipt(value) {
        clearTimeout(expiration);
        actionReceipt = value;
        const needsHostReload = value?.status === 'applied' && confirmation?.id === value.id
          && confirmation.expectsLife && !Number.isSafeInteger(value.amount);
        if (confirmation && value?.id === confirmation.id && ['applied', 'rejected'].includes(value.status)) {
          confirmation.resolve(value.status === 'applied' ? value : false);
        }
        if (waitingAction() && ['pending', 'processing'].includes(value?.status)) {
          actionMessage = 'Aguardando confirmação do mestre…';
          expiration = setTimeout(() => {
            actionMessage = 'O mestre não confirmou a alteração. Confira o combate antes de reenviar.';
            render();
          }, Math.max(0, value.time + 120_000 - Date.now()));
        } else {
          actionMessage = needsHostReload ? 'Recarregue a página do mestre para sincronizar PV.'
            : value?.status === 'applied' ? 'Alteração aplicada.'
            : value?.status === 'rejected' ? 'Alteração recusada. Confira o encontro e suas permissões.'
              : value ? 'O mestre não confirmou a última alteração.' : '';
        }
        render();
      },
    });
    const nick = initializePlayerAccount(user, () => session.leave());
    if (nick) {
      profileRef = ref(db, `playerProfiles/${user.uid}`);
      onValue(profileRef, snapshot => {
        profile = snapshot.val() || {};
        profileLoaded = true;
        if (!entry && !nameEdited && profile.character?.name) nameInput.value = profile.character.name;
        if (!bonusEdited && Number.isInteger(profile.bonus)) bonus.value = profile.bonus;
        render();
      });
    }
    onValue(ref(db, `rooms/${roomId}/open`), snapshot => {
      open = snapshot.val() === true;
      connecting = false;
      render();
    }, () => {
      open = false;
      connecting = false;
      unavailable = true;
      setRole(false);
      receiveCombat(null);
    });
  }

  if (!/^[a-f0-9]{32}$/.test(roomId)) {
    roomStatus.textContent = 'Abra o convite enviado pelo mestre.';
    message.textContent = 'Abra o link de convite que o mestre enviou.';
    characterStatus.textContent = 'Abra o link de convite que o mestre enviou.';
  } else {
    let activeUid = null;
    let starting = false;
    onAuthStateChanged(auth, async user => {
      if (activeUid) {
        if (user?.uid !== activeUid) location.reload();
        return;
      }
      if (starting) return;
      starting = true;
      try {
        const player = user && (user.isAnonymous || playerNick(user.email)) ? user : (await signInAnonymously(auth)).user;
        activeUid = player.uid;
        openRoom(player);
      } catch {
        roomStatus.textContent = 'Não foi possível entrar. Recarregue a página.';
        message.textContent = 'Não foi possível entrar na sala. Recarregue a página para tentar de novo.';
        characterStatus.textContent = 'Não foi possível entrar. Recarregue a página.';
      }
    });
  }
}
