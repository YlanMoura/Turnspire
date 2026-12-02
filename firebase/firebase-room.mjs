import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js';
import { connectAuthEmulator, getAuth } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js';
import { connectDatabaseEmulator, getDatabase } from 'https://www.gstatic.com/firebasejs/12.5.0/firebase-database.js';
import { config, emulated } from './firebase-config.mjs';

const playerPage = location.pathname.endsWith('/sala.html');
const app = initializeApp(config, playerPage ? 'turnspire-player' : 'turnspire-host');
export const auth = getAuth(app);
export const db = getDatabase(app);
if (emulated) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

export function newId() {
  return crypto.randomUUID().replaceAll('-', '');
}

export function escapeHtml(value) {
  const chars = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, char => chars[char]);
}

export function describeRoll(entry) {
  if (entry.mode === 'manual') return 'Total informado';
  const dice = entry.mode === 'advantage' ? `d20 ${entry.die1} e ${entry.die2} · vantagem` : `d20 ${entry.die1}`;
  const bonus = entry.bonus >= 0 ? `+${entry.bonus}` : String(entry.bonus);
  return `${dice} · bônus ${bonus}`;
}
