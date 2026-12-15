import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { playerEmail, playerNick } from './player-identity.mjs';

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { emulator: { type: 'boolean' }, project: { type: 'string' } },
  });
  const email = positionals.length === 1 ? playerEmail(positionals[0]) : '';
  const project = values.emulator ? 'demo-turnspire' : values.project;
  if (!email || (values.emulator && values.project) || !/^[a-z][a-z0-9-]{4,29}$/.test(project || '')) {
    throw new Error('Uso: node firebase/reset-player-password.mjs NICK --project ID_DO_PROJETO (ou --emulator para teste)');
  }

  const base = values.emulator ? 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1' : 'https://identitytoolkit.googleapis.com/v1';
  let token = 'owner';
  if (!values.emulator) {
    try {
      token = execFileSync('gcloud', ['auth', 'print-access-token', '--quiet'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      throw new Error('Abra o Google Cloud Shell na conta que administra o Firebase e rode o comando por lá.');
    }
  }

  async function request(action, body) {
    const response = await fetch(`${base}/projects/${project}/accounts:${action}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(!values.emulator ? { 'X-Goog-User-Project': project } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`Firebase recusou a operação (${response.status}). Confira o projeto e as permissões de Authentication.`);
    }
    return response.json();
  }

  const { users = [] } = await request('lookup', { email: [email] });
  const user = users.find(account => account.email === email);
  if (!user) throw new Error('O nick não foi encontrado nesse projeto.');
  const password = `Ts-${randomBytes(12).toString('base64url')}!`;
  await request('update', { localId: user.localId, password });
  console.log(`Nova senha para ${playerNick(email)}: ${password}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
