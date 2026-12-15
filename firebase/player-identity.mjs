export const nickPattern = '[a-z0-9_]{3,24}';
export const playerEmailDomain = 'turnspire.invalid';

export function normalizeNick(value) {
  return value.trim().toLowerCase();
}

export function playerEmail(value) {
  const nick = normalizeNick(value);
  return new RegExp(`^${nickPattern}$`).test(nick) ? `${nick}@${playerEmailDomain}` : '';
}

export function playerNick(email) {
  const nick = email?.split('@')[0] || '';
  return email && playerEmail(nick) === email ? nick : '';
}
