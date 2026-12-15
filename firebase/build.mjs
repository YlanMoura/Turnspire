import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { roomRules } from './rules.mjs';

const root = new URL('../', import.meta.url);
const output = new URL('.firebase/', root);
const emulated = process.argv.includes('--emulator');
const prefix = emulated ? 'turnspire-emulator' : 'turnspire';
const publicDirectory = `${prefix}-site`;
const databaseRules = `${prefix}.database.rules.json`;
const site = new URL(`${publicDirectory}/`, output);
const settings = emulated
  ? { config: { apiKey: 'turnspire-emulator', projectId: 'demo-turnspire', authDomain: 'localhost', databaseURL: 'https://demo-turnspire-default-rtdb.firebaseio.com' }, ownerEmail: 'mestre@example.test' }
  : JSON.parse(await readFile(new URL('turnspire-live.json', output), 'utf8'));
const { config, ownerEmail } = settings;
if (!config?.projectId || !config.apiKey || !config.authDomain || !config.databaseURL || !ownerEmail) {
  throw new Error('A configuração do Firebase está incompleta.');
}

await mkdir(site, { recursive: true });
const roomFiles = [
  'salas.css', 'firebase-room.mjs', 'room-host.mjs', 'room-player.mjs', 'combat-public.mjs', 'combat-sync.mjs',
  'room-session.mjs', 'room-editor.mjs', 'room-moderator.mjs',
  'player-account.mjs', 'player-identity.mjs',
];
const publishedFiles = new Set(['index.html', 'sala.html', 'firebase-config.mjs', ...roomFiles]);
if ((await readdir(site)).some(name => !publishedFiles.has(name))) {
  throw new Error('A pasta de publicação contém arquivos que não fazem parte do Turnspire.');
}
const encounterPage = await readFile(new URL('index.html', root), 'utf8');
const initiativeDialog = await readFile(new URL('firebase/sala.html', root), 'utf8');
const playerHeader = `<div class="player-actions">
        <span class="player-room-status" id="playerRoomStatus" role="status">Conectando à sala…</span>
        <button class="btn primary" type="button" id="openPlayerInitiative" disabled>Enviar iniciativa</button>
        <button class="btn violet" type="button" id="openMyCombatant" hidden>Meu personagem</button>
        <button class="btn violet" type="button" id="openModerator" hidden>Moderação</button>
        <button class="btn violet" type="button" id="openPlayerAccount" hidden>Entrar ou cadastrar</button>
      </div>`;
const playerPage = encounterPage
  .replace('<html lang="pt-BR">', '<html lang="pt-BR" class="player-view">')
  .replace('<title>Turnspire Studio — Combate e Fichas Criativas</title>', '<title>Combate compartilhado · Turnspire Studio</title>')
  .replace('Combate ágil e fichas com personalidade própria.', 'Combate compartilhado em tempo real.')
  .replace(/<!-- host-only:start -->[\s\S]*?<!-- host-only:end -->/g, '')
  .replace(/\/\* host-only:start \*\/[\s\S]*?\/\* host-only:end \*\//g, '')
  .replace('<!-- player:stylesheet -->', '<link rel="stylesheet" href="./salas.css">')
  .replace('<!-- player:header -->', playerHeader)
  .replace('<!-- player:follow -->', '<button class="btn small violet" type="button" id="followPlayerTurn" hidden>Seguir turno ativo</button>')
  .replace('<!-- player:initiative -->', initiativeDialog);
await Promise.all([
  writeFile(new URL('index.html', site), encounterPage),
  writeFile(new URL('sala.html', site), playerPage),
  ...roomFiles.map(name =>
    copyFile(new URL(`firebase/${name}`, root), new URL(name, site))
  ),
  writeFile(new URL('firebase-config.mjs', site), `export const config = ${JSON.stringify(config, null, 2)};\nexport const emulated = ${emulated};\n`),
  writeFile(new URL(databaseRules, output), JSON.stringify(roomRules(ownerEmail), null, 2) + '\n'),
]);
const base = JSON.parse(await readFile(new URL('firebase.json', root), 'utf8'));
const deployConfig = {
  database: { rules: databaseRules },
  hosting: { ...base.hosting, public: publicDirectory },
};
if (emulated) deployConfig.emulators = base.emulators;
else {
  Object.assign(deployConfig, {
    auth: { providers: { anonymous: true, emailPassword: true, googleSignIn: {
      oAuthBrandDisplayName: 'Turnspire Studio',
      supportEmail: ownerEmail,
    } } },
  });
}
const configFile = emulated ? 'turnspire-emulator.firebase.json' : 'turnspire-live.firebase.json';
await writeFile(new URL(configFile, output), JSON.stringify(deployConfig, null, 2) + '\n');
console.log(emulated ? 'Versão de teste preparada.' : 'Versão para publicação preparada.');
