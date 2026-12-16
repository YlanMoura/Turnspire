import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { get, onValue, ref, runTransaction, set, update } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { auth, db, describeRoll, escapeHtml, newId } from './firebase-room.mjs';
import { config, emulated } from './firebase-config.mjs';
import { playerEmail } from './player-identity.mjs';
import { publishCombat } from './combat-sync.mjs';
import { roomCombatantKey } from './combat-public.mjs';
import { watchHostSession } from './room-session.mjs';
import { changeCombatHp, setCombatCondition } from './combat-actions.mjs';

export function initializeHost(trigger, tracker) {
  const dialog = document.createElement('dialog');
  dialog.id = 'turnspireRoomDialog';
  dialog.className = 'room-dialog';
  dialog.setAttribute('aria-labelledby', 'hostTitle');
  dialog.innerHTML = `
    <header class="room-host-heading">
      <div><p class="room-brand">Turnspire Studio</p><h2 id="hostTitle">Sala online</h2></div>
      <button class="room-action" type="button" data-room-action="close" aria-label="Fechar sala online">×</button>
    </header>
    ${emulated ? '<p class="room-message room-preview">Prévia local · teste no mesmo computador</p>' : ''}
    <p id="hostMessage" class="room-message" role="status">Conectando ao Firebase…</p>
    <div id="hostSession"></div>
    <details id="playerDirectory" class="player-directory" hidden>
      <summary id="playerDirectoryHeading">Contas dos jogadores</summary>
      <p class="room-message">Para redefinir uma senha, copie o comando do jogador e execute na pasta do projeto ${emulated ? 'com o emulador aberto' : 'no Google Cloud Shell'}.</p>
      <ul id="playerDirectoryList"></ul>
      <div class="room-link" id="playerRecovery" hidden>
        <input id="playerRecoveryCommand" aria-label="Comando para redefinir senha" readonly>
      </div>
      <p class="token-help" id="playerRecoveryMessage" role="status"></p>
    </details>
  `;
  document.body.append(dialog);

  const body = dialog.querySelector('#hostSession');
  const directory = dialog.querySelector('#playerDirectory');
  const directoryList = dialog.querySelector('#playerDirectoryList');
  const directoryHeading = dialog.querySelector('#playerDirectoryHeading');
  const recovery = dialog.querySelector('#playerRecovery');
  const recoveryCommand = dialog.querySelector('#playerRecoveryCommand');
  const recoveryMessage = dialog.querySelector('#playerRecoveryMessage');
  const message = dialog.querySelector('#hostMessage');
  const button = (action, label, kind = '') =>
    `<button class="room-action ${kind}" type="button" data-room-action="${action}">${label}</button>`;
  let user = null;
  let roomId = '';
  let room = null;
  let stopRoom = null;
  let publication = null;
  let stopSession = null;
  let presence = {};
  let moderators = {};
  let accounts = {};
  let stopDirectory;
  let busy = false;
  const members = document.getElementById('roomMembers');
  const memberList = document.getElementById('roomMembersList');

  const key = () => `turnspire.room.host.${user.uid}`;
  const invite = () => new URL(`./sala.html#${roomId}`, location.href).href;
  const boundId = (uid, entry) => room?.characters?.[uid]?.[entry.id];

  directoryList.addEventListener('click', async event => {
    const control = event.target.closest('[data-recover-nick]');
    const nick = control?.dataset.recoverNick;
    if (!nick || !playerEmail(nick)) return;
    const destination = emulated ? '--emulator' : `--project ${config.projectId}`;
    const command = `node firebase/reset-player-password.mjs ${nick} ${destination}`;
    recoveryCommand.value = command;
    recovery.hidden = false;
    try {
      await navigator.clipboard.writeText(command);
      recoveryMessage.textContent = 'Comando copiado.';
    } catch {
      recoveryCommand.select();
      recoveryMessage.textContent = 'Copie o comando selecionado.';
    }
  });

  function renderMembers() {
    members.hidden = !room;
    const uids = [...new Set([...Object.keys(presence), ...Object.keys(moderators)])];
    uids.sort((first, second) => Number(Boolean(presence[second])) - Number(Boolean(presence[first])));
    memberList.innerHTML = uids.map(uid => {
      const nick = accounts[uid];
      const name = room?.submissions?.[uid]?.name ?? nick ?? `Jogador ${uid.slice(0, 6)}`;
      const role = moderators[uid] === true;
      return `<li>
        <div><strong>${escapeHtml(name)}</strong><small><i class="${presence[uid] ? 'online' : ''}"></i>${presence[uid] ? 'Online' : 'Offline'}${role ? ' · Moderador' : ''}${nick && nick !== name ? ` · ${escapeHtml(nick)}` : ''}</small></div>
        <button class="btn small violet" type="button" data-member="${escapeHtml(uid)}">${role ? 'Remover cargo' : 'Tornar mod'}</button>
      </li>`;
    }).join('') || '<li class="room-message">Nenhum jogador conectado.</li>';
  }

  memberList.addEventListener('click', async event => {
    const control = event.target.closest('[data-member]');
    if (!control || !room) return;
    const uid = control.dataset.member;
    const promote = moderators[uid] !== true;
    if (promote && !confirm('Dar acesso aos controles do combate, aos PV privados e às notas do encontro?')) return;
    control.disabled = true;
    try {
      await set(ref(db, `roomModerators/${roomId}/${uid}`), promote ? true : null);
    } catch {
      tracker.report('Não foi possível atualizar o cargo.');
    } finally {
      control.disabled = false;
    }
  });

  function render() {
    renderMembers();
    const entries = Object.entries(room?.submissions ?? {}).sort((a, b) => a[1].timestamp - b[1].timestamp);
    const pending = entries.filter(([, entry]) => entry.status === 'pending').length;
    trigger.textContent = pending ? `Sala online · ${pending}` : 'Sala online';
    if (!user) {
      body.innerHTML = button('login', emulated ? 'Entrar como mestre de teste' : 'Entrar como mestre com Google', 'room-primary');
    } else if (!room) {
      body.innerHTML = `<div class="room-actions">${button('create', 'Criar sala', 'room-primary')}${button('logout', 'Sair')}</div>`;
    } else {
      const cards = entries.map(([uid, entry]) => {
        const accepted = entry.status === 'accepted';
        const pending = entry.status === 'pending';
        const canImport = accepted && !tracker.contains(boundId(uid, entry));
        let actions = '';
        if (pending) actions = button('accept', 'Aceitar e inserir', 'room-primary') + button('decline', 'Pedir outro envio');
        if (canImport) actions = button('insert', 'Inserir na fila', 'room-primary');
        if (accepted && boundId(uid, entry)) actions += button('inspiration', 'Alternar Inspiração Heroica');
        const status = { pending: 'Pendente', accepted: 'Aceita', declined: 'Aguardando reenvio' }[entry.status];
        return `<article class="room-entry" data-uid="${escapeHtml(uid)}">
          <div class="room-score">${entry.total}</div>
          <div><strong>${escapeHtml(entry.name)}</strong><small>${describeRoll(entry)}</small><span class="room-entry-status">${status}</span></div>
          ${actions ? `<div class="room-actions">${actions}</div>` : ''}
        </article>`;
      }).join('');
      const inviteLink = escapeHtml(invite());
      const inviteAction = emulated
        ? `<a class="room-action room-primary" href="${inviteLink}" target="_blank" rel="noopener">Abrir como jogador ↗</a>`
        : button('copy', 'Copiar link', 'room-primary');
      body.innerHTML = `
        <div class="room-invite">
          <label for="hostInvite">${emulated ? 'Link local de teste' : 'Link dos jogadores'}</label>
          <div class="room-link"><input id="hostInvite" value="${inviteLink}" readonly>${inviteAction}</div>
          ${emulated ? '<small class="room-preview">Use a versão publicada para enviar convites a outros computadores.</small>' : ''}
          <div class="room-actions">
            ${button('members', 'Jogadores online')}
            ${button('end-turn-setting', room.allowEndTurn ? 'Restringir fim de turno' : 'Permitir fim de turno pelo jogador')}
            ${button('toggle', room.open ? 'Fechar envios' : 'Abrir envios')}
            ${button('reset', 'Nova coleta')}
            ${button('logout', 'Sair')}
          </div>
        </div>
        <div class="room-inbox">
          <h3>Iniciativas recebidas <span>${pending} pendente${pending === 1 ? '' : 's'}</span></h3>
          ${cards || '<p class="room-message">Aguardando o primeiro envio.</p>'}
        </div>
      `;
    }
    if (busy) {
      body.querySelectorAll('button').forEach(control => { control.disabled = control.dataset.roomAction !== 'copy'; });
    }
  }

  function subscribe(id) {
    stopRoom?.();
    stopOnline();
    roomId = id;
    let initialRoom = true;
    stopRoom = onValue(ref(db, `rooms/${id}`), snapshot => {
      room = snapshot.val();
      if (room && initialRoom) {
        initialRoom = false;
        migrateCharacters(id).catch(() => tracker.report('Não foi possível vincular personagens de uma versão anterior.'));
      }
      if (room && !publication) {
        publication = publishCombat(id, tracker,
          () => tracker.report('Não foi possível sincronizar o combate com os jogadores.'),
          () => Object.keys(moderators).length > 0);
        stopSession = watchHostSession(id, {
          onPresence(value) { presence = value; renderMembers(); },
          onModerators(value) {
            const changed = Boolean(Object.keys(moderators).length) !== Boolean(Object.keys(value).length);
            moderators = value;
            if (changed) publication?.refresh();
            renderMembers();
          },
          apply: applyRoomAction,
          report: () => tracker.report('Não foi possível sincronizar os controles da sessão.'),
        });
      }
      if (!room) stopOnline();
      message.textContent = room?.open ? 'A sala está recebendo iniciativas.' : 'A coleta está fechada.';
      render();
    }, () => {
      stopOnline();
      room = null;
      localStorage.removeItem(key());
      message.textContent = 'A sala anterior ficou indisponível. Você pode criar uma nova.';
      render();
    });
  }

  async function migrateCharacters(id) {
    const entries = Object.entries(room.submissions || {}).filter(([, entry]) => entry.status === 'accepted');
    const counts = new Map();
    for (const [, entry] of entries) counts.set(entry.id, (counts.get(entry.id) || 0) + 1);
    const claimed = new Set(Object.values(room.characters || {}).flatMap(Object.values));
    const changes = {};
    for (const [uid, entry] of entries) {
      const legacy = `sala-${id}-${entry.id}`;
      if (!boundId(uid, entry) && counts.get(entry.id) === 1 && !claimed.has(legacy) && tracker.contains(legacy)) {
        changes[`characters/${uid}/${entry.id}`] = legacy;
      }
    }
    if (Object.keys(changes).length) await update(ref(db, `rooms/${id}`), changes);
  }

  function stopOnline() {
    publication?.stop();
    stopSession?.();
    publication = null;
    stopSession = null;
    presence = {};
    moderators = {};
  }

  onAuthStateChanged(auth, currentUser => {
    stopRoom?.();
    stopOnline();
    stopRoom = null;
    room = null;
    roomId = '';
    user = currentUser && !currentUser.isAnonymous ? currentUser : null;
    stopDirectory?.();
    accounts = {};
    directory.hidden = !user;
    directoryList.replaceChildren();
    directoryHeading.textContent = 'Contas dos jogadores';
    recovery.hidden = true;
    recoveryMessage.textContent = '';
    if (user) {
      stopDirectory = onValue(ref(db, 'playerAccounts'), snapshot => {
        accounts = snapshot.val() || {};
        const nicks = Object.values(accounts).sort((a, b) => a.localeCompare(b, 'pt-BR'));
        directoryHeading.textContent = `Contas dos jogadores · ${nicks.length}`;
        directoryList.innerHTML = nicks.map(nick => {
          const label = escapeHtml(nick);
          return `<li><span>${label}</span><button class="room-action" type="button" data-recover-nick="${label}" aria-label="Copiar recuperação de ${label}">Copiar recuperação</button></li>`;
        }).join('') || '<li>Nenhuma conta cadastrada.</li>';
        renderMembers();
      }, () => {
        directoryList.innerHTML = '<li>Lista indisponível. Confira a conta do mestre.</li>';
      });
    }
    const saved = user ? localStorage.getItem(key()) : null;
    if (saved && /^[a-f0-9]{32}$/.test(saved)) {
      subscribe(saved);
      message.textContent = 'Abrindo sua sala…';
    } else {
      message.textContent = user ? 'Crie uma sala para receber as iniciativas da mesa.'
        : emulated ? 'Use uma sessão de teste para abrir a sala por aqui.' : 'Entre com a conta Google que administra o Turnspire.';
    }
    render();
  });

  async function applyDecision(uid, action, expected) {
    const id = roomId;
    const entry = room?.submissions?.[uid];
    if (!entry || (expected && expected !== entry.id)) return false;
    if (action === 'insert') {
      if (entry.status !== 'accepted') return false;
      await insertCharacter(id, uid, entry);
      render();
      return true;
    }
    const status = action === 'accept' ? 'accepted' : 'declined';
    const entryRef = ref(db, `rooms/${id}/submissions/${uid}`);
    const result = await runTransaction(entryRef, current => {
      if (current?.id === entry.id && current.status === 'pending') return { ...current, status };
    }, { applyLocally: false });
    if (!result.committed) {
      message.textContent = 'O jogador atualizou o envio. Confira a iniciativa mais recente.';
      return false;
    }
    if (status === 'accepted') await insertCharacter(id, uid, result.snapshot.val());
    return true;
  }

  async function insertCharacter(id, uid, entry) {
    const existing = boundId(uid, entry);
    const characterId = existing || `sala-${id}-${uid}-${entry.id}`;
    if (tracker.contains(characterId)) return;
    if (!existing) await set(ref(db, `rooms/${id}/characters/${uid}/${entry.id}`), characterId);
    const profile = await get(ref(db, `playerProfiles/${uid}/character`)).then(snapshot => snapshot.val(), () => null);
    if (roomId === id) tracker.insert(characterId, entry, profile?.name === entry.name ? profile : null);
  }

  async function applyRoomAction(command, own) {
    if (!room) return false;
    if (command.endTurn && (room.allowEndTurn !== true ||
      (await get(ref(db, `rooms/${roomId}/allowEndTurn`))).val() !== true)) return false;
    if (!own) {
      if (['accept', 'decline', 'insert'].includes(command.kind)) {
        return applyDecision(command.target, command.kind, command.submission);
      }
      if (command.kind === 'toggle') {
        await set(ref(db, `rooms/${roomId}/open`), !room.open);
        return true;
      }
      if (command.kind === 'reset') {
        await update(ref(db, `rooms/${roomId}`), { submissions: null, open: true });
        return true;
      }
    }
    const change = own ? { ...command, target: roomCombatantKey(command.target) } : command;
    return tracker.apply(change, own, roomCombatantKey, changeCombatHp, setCombatCondition);
  }

  dialog.addEventListener('click', async event => {
    const control = event.target.closest('[data-room-action]');
    if (!control) return;
    const action = control.dataset.roomAction;
    if (action === 'close') return dialog.close();
    if (action === 'members') {
      dialog.close();
      members.scrollIntoView({ block: 'nearest' });
      document.getElementById('roomMembersHeading').focus({ preventScroll: true });
      return;
    }
    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(invite());
        message.textContent = 'Link copiado. Envie para os jogadores.';
      } catch {
        const input = body.querySelector('#hostInvite');
        input.select();
        message.textContent = 'Selecionei o link para você copiar.';
      }
      return;
    }
    if (busy || (action !== 'login' && !user)) return;
    if (action === 'reset' && !confirm('Começar uma nova coleta e limpar os envios anteriores da sala?')) return;
    const uid = control.closest('[data-uid]')?.dataset.uid;
    busy = true;
    try {
      switch (action) {
        case 'end-turn-setting':
          await set(ref(db, `rooms/${roomId}/allowEndTurn`), room.allowEndTurn !== true);
          break;
        case 'inspiration': {
          const entry = room?.submissions?.[uid];
          if (entry && boundId(uid, entry)) {
            const result = await runTransaction(ref(db, `roomInspiration/${roomId}/${uid}/${entry.id}`), current => current !== true);
            message.textContent = result.snapshot.val() === true ? 'Inspiração concedida.' : 'Inspiração removida.';
          }
          break;
        }
        case 'login': {
          if (emulated) {
            const demoUser = { sub: 'turnspire-local-host', email: 'mestre@example.test', email_verified: true };
            await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify(demoUser)));
          } else {
            await signInWithPopup(auth, new GoogleAuthProvider());
          }
          break;
        }
        case 'logout':
          await signOut(auth);
          break;
        case 'create': {
          const id = newId();
          await set(ref(db, `rooms/${id}`), { owner: user.uid, open: true });
          localStorage.setItem(key(), id);
          subscribe(id);
          break;
        }
        case 'toggle':
          await set(ref(db, `rooms/${roomId}/open`), !room.open);
          break;
        case 'reset':
          await update(ref(db, `rooms/${roomId}`), { submissions: null, open: true });
          break;
        case 'accept':
        case 'decline':
        case 'insert':
          await applyDecision(uid, action);
          break;
      }
    } catch (error) {
      message.textContent = action === 'create' && /permission.denied/i.test(error.message)
        ? 'Entre com a conta Google autorizada a administrar o Turnspire.'
        : 'A ação não foi concluída. Confira sua conexão e tente novamente.';
    } finally {
      busy = false;
      render();
    }
  });

  return () => {
    render();
    if (!dialog.open) dialog.showModal();
  };
}
