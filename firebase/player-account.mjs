import {
  browserLocalPersistence, setPersistence,
  signInWithEmailAndPassword, signOut, updatePassword,
} from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { ref, set } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { auth, db } from './firebase-room.mjs';
import { config, emulated } from './firebase-config.mjs';
import { playerEmail, playerNick } from './player-identity.mjs';

async function registerGuest(user, email, password) {
  // accounts:signUp upgrades the same UID with email enumeration protection enabled.
  const api = 'identitytoolkit.googleapis.com/v1/accounts:signUp';
  const base = emulated ? 'http://127.0.0.1:9099/' : 'https://';
  const response = await fetch(`${base}${api}?key=${encodeURIComponent(config.apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: await user.getIdToken(), email, password, returnSecureToken: true }),
  });
  if (!response.ok) {
    const data = await response.json();
    throw new Error(data.error?.message?.split(' : ')[0]);
  }
}

export function initializePlayerAccount(user, beforeSwitch) {
  const trigger = document.getElementById('openPlayerAccount');
  const dialog = document.getElementById('playerAccount');
  const message = document.getElementById('playerAccountMessage');
  const form = document.getElementById('playerCredentials');
  const signedIn = document.getElementById('playerSignedIn');
  const changeForm = document.getElementById('playerChangePassword');
  const nick = playerNick(user.email);
  const password = form.elements.password;
  const changePassword = changeForm.elements.password;
  const logout = document.getElementById('playerSignOut');
  let busy = false;

  function setBusy(value) {
    busy = value;
    for (const control of dialog.querySelectorAll('fieldset, #playerSignOut')) control.disabled = value;
  }

  function failed(error, mode) {
    switch (error.code || error.message) {
      case 'auth/email-already-in-use':
      case 'auth/credential-already-in-use':
      case 'EMAIL_EXISTS': return 'Esse nick já existe. Use Entrar ou escolha outro nick.';
      case 'auth/weak-password':
      case 'auth/password-does-not-meet-requirements':
      case 'WEAK_PASSWORD':
      case 'PASSWORD_DOES_NOT_MEET_REQUIREMENTS': return 'Escolha uma senha que atenda aos requisitos do Firebase.';
      case 'auth/requires-recent-login': return 'Saia e entre com a senha atual antes de alterá-la.';
      case 'auth/too-many-requests': return 'Muitas tentativas. Aguarde um pouco e tente de novo.';
      case 'auth/network-request-failed': return 'Não foi possível conectar. Veja sua conexão e tente de novo.';
      case 'auth/operation-not-allowed':
      case 'OPERATION_NOT_ALLOWED': return 'O login por senha ainda não está habilitado no Firebase.';
      default: return mode === 'login' ? 'Confira o nick e a senha. Se esqueceu, fale com o mestre.'
        : 'Não foi possível concluir. Tente novamente.';
    }
  }

  trigger.hidden = false;
  trigger.textContent = nick ? `Conta · ${nick}` : 'Entrar ou cadastrar';
  form.hidden = Boolean(nick);
  signedIn.hidden = !nick;
  document.getElementById('playerAccountNick').textContent = nick;
  if (nick) {
    set(ref(db, `playerAccounts/${user.uid}`), nick).catch(() => {
      message.textContent = 'O mestre ainda não consegue ver sua conta. Recarregue para tentar de novo.';
    });
  }

  trigger.addEventListener('click', () => {
    dialog.showModal();
  });
  document.getElementById('closePlayerAccount').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    password.value = '';
    changePassword.value = '';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const mode = event.submitter?.value || 'login';
    const email = playerEmail(form.elements.nick.value);
    if (busy || !email) return;
    const secret = password.value;
    setBusy(true);
    message.textContent = 'Conectando…';
    let restorePresence;
    try {
      await setPersistence(auth, browserLocalPersistence);
      if (mode === 'register') {
        await registerGuest(user, email, secret);
      } else {
        restorePresence = await beforeSwitch();
      }
      await signInWithEmailAndPassword(auth, email, secret);
      location.reload();
    } catch (error) {
      restorePresence?.();
      if (mode === 'register' && !auth.currentUser?.isAnonymous) location.reload();
      else message.textContent = failed(error, mode);
    } finally {
      password.value = '';
      setBusy(false);
    }
  });

  logout.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    let restorePresence;
    try {
      restorePresence = await beforeSwitch();
      await signOut(auth);
      location.reload();
    } catch {
      restorePresence?.();
      message.textContent = 'Não foi possível sair. Tente novamente.';
      setBusy(false);
    }
  });

  changeForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await updatePassword(user, changePassword.value);
      message.textContent = 'Senha alterada.';
    } catch (error) {
      message.textContent = failed(error);
    } finally {
      changePassword.value = '';
      setBusy(false);
    }
  });

  return nick;
}
