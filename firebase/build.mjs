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
  'combat-actions.mjs', 'condition-display.mjs',
  'personal-combat.mjs', 'personal-turn.mjs', 'personal-model.mjs',
];
const publishedFiles = new Set(['index.html', 'sala.html', 'firebase-config.mjs', ...roomFiles]);
if ((await readdir(site)).some(name => !publishedFiles.has(name))) {
  throw new Error('A pasta de publicação contém arquivos que não fazem parte do Turnspire.');
}
const encounterPage = await readFile(new URL('index.html', root), 'utf8');
const initiativeDialog = await readFile(new URL('firebase/sala.html', root), 'utf8');
const playerHeader = `<div class="player-actions">
        <span class="player-room-status" id="playerRoomStatus" role="status">Conectando à sala…</span>
        <span id="personalTurnCompact" class="personal-turn-compact" hidden></span>
        <button class="btn violet" type="button" id="openMyCombatant">Meu personagem</button>
        <button class="btn violet" type="button" id="openModerator" hidden>Moderação</button>
        <button class="btn violet" type="button" id="openPlayerAccount" hidden>Entrar ou cadastrar</button>
      </div>`;
const playerNavigation = `<nav id="playerNavigation" aria-label="Seções do combate">
      <span id="personalTurnNav" class="personal-turn-compact" role="status" hidden></span>
      <button type="button" data-player-section="personagem" aria-controls="myCharacter">Personagem</button>
      <button type="button" data-player-section="combate" aria-controls="playerStage" aria-current="page">Combate</button>
      <button type="button" data-player-section="iniciativa" aria-controls="playerTimeline">Iniciativa</button>
    </nav>`;
const playerCharacter = `<aside id="myCharacter" class="panel room-player player-character" aria-labelledby="myCharacterHeading">
        <header class="panel-header">
          <div class="panel-title">
            <h2 id="myCharacterHeading" tabindex="-1">Meu personagem</h2>
            <p id="myCharacterStatus" role="status">Conectando à sala…</p>
          </div>
        </header>
        <div class="player-character-body">
          <button class="btn primary full" type="button" id="openPlayerInitiative" disabled>Enviar iniciativa</button>
          <div id="myCharacterEditor"></div>
          <div id="personalCombat" hidden></div>
        </div>
      </aside>`;
const playerPage = encounterPage
  .replace('<html lang="pt-BR">', '<html lang="pt-BR" class="player-view">')
  .replace('<title>Turnspire Studio — Combate e Fichas Criativas</title>', '<title>Combate compartilhado · Turnspire Studio</title>')
  .replace('Combate ágil e fichas com personalidade própria.', 'Combate compartilhado em tempo real.')
  .replace(/<!-- host-only:start -->[\s\S]*?<!-- host-only:end -->/g, '')
  .replace(/\/\* host-only:start \*\/[\s\S]*?\/\* host-only:end \*\//g, '')
  .replace('<!-- player:stylesheet -->', '<link rel="stylesheet" href="./salas.css">')
  .replace('<!-- player:header -->', playerHeader)
  .replace('<!-- player:character -->', playerCharacter)
  .replace('<!-- player:turn -->', `<div class="personal-turn" id="personalTurn" hidden>
      <p id="personalTurnMessage" role="status"></p>
      <button class="btn primary" id="endPersonalTurn" type="button" hidden>Encerrar meu turno →</button>
    </div>`)
  .replace('<section class="workspace">', '<section class="workspace" data-player-section="combate">')
  .replace('<section class="panel stage-panel">', '<section class="panel stage-panel" id="playerStage">')
  .replace('<aside class="panel timeline-panel">', '<aside class="panel timeline-panel" id="playerTimeline">')
  .replace('<aside class="panel target-panel">', '<aside class="panel target-panel player-target-drawer" id="playerTarget" aria-label="Ficha do alvo" hidden>')
  .replace('<!-- player:follow -->', `<button class="btn small player-target-close" id="closePlayerTarget" type="button" aria-label="Fechar ficha do alvo">×</button>
    <label class="player-target-switch">Combatente<select class="control" id="playerTargetSelect"></select></label>`)
  .replace('<!-- player:navigation -->', playerNavigation)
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
