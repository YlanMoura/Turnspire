import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { onValue, ref, runTransaction, set, update } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { auth, db, describeRoll, escapeHtml, newId } from './firebase-room.mjs';
import { emulated } from './firebase-config.mjs';
import { publishCombat } from './combat-sync.mjs';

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
  `;
  document.body.append(dialog);

  const body = dialog.querySelector('#hostSession');
  const message = dialog.querySelector('#hostMessage');
  const button = (action, label, kind = '') =>
    `<button class="room-action ${kind}" type="button" data-room-action="${action}">${label}</button>`;
  let user = null;
  let roomId = '';
  let room = null;
  let stopRoom = null;
  let stopPublishing = null;
  let busy = false;

  const key = () => `turnspire.room.host.${user.uid}`;
  const invite = () => new URL(`./sala.html#${roomId}`, location.href).href;

  function render() {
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
        const canImport = accepted && !tracker.contains(roomId, entry.id);
        let actions = '';
        if (pending) actions = button('accept', 'Aceitar e inserir', 'room-primary') + button('decline', 'Pedir outro envio');
        if (canImport) actions = button('insert', 'Inserir na fila', 'room-primary');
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
    stopPublishing?.();
    stopPublishing = null;
    roomId = id;
    stopRoom = onValue(ref(db, `rooms/${id}`), snapshot => {
      room = snapshot.val();
      if (room && !stopPublishing) {
        stopPublishing = publishCombat(id, tracker, () => tracker.report('Não foi possível sincronizar o combate com os jogadores.'));
      }
      message.textContent = room?.open ? 'A sala está recebendo iniciativas.' : 'A coleta está fechada.';
      render();
    }, () => {
      stopPublishing?.();
      stopPublishing = null;
      room = null;
      localStorage.removeItem(key());
      message.textContent = 'A sala anterior ficou indisponível. Você pode criar uma nova.';
      render();
    });
  }

  onAuthStateChanged(auth, currentUser => {
    stopRoom?.();
    stopPublishing?.();
    stopRoom = null;
    stopPublishing = null;
    room = null;
    roomId = '';
    user = currentUser && !currentUser.isAnonymous ? currentUser : null;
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

  async function applyDecision(uid, action) {
    const entry = room?.submissions?.[uid];
    if (!entry) return;
    if (action === 'insert') {
      tracker.insert(roomId, entry);
      render();
      return;
    }
    const status = action === 'accept' ? 'accepted' : 'declined';
    const entryRef = ref(db, `rooms/${roomId}/submissions/${uid}`);
    const result = await runTransaction(entryRef, current => {
      if (current?.id === entry.id && current.status === 'pending') return { ...current, status };
    }, { applyLocally: false });
    if (!result.committed) {
      message.textContent = 'O jogador atualizou o envio. Confira a iniciativa mais recente.';
      return;
    }
    if (status === 'accepted') tracker.insert(roomId, result.snapshot.val());
  }

  dialog.addEventListener('click', async event => {
    const control = event.target.closest('[data-room-action]');
    if (!control) return;
    const action = control.dataset.roomAction;
    if (action === 'close') return dialog.close();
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
