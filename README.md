# Turnspire

Turnspire é uma aplicação web para organizar combates e fichas de RPG. Abre localmente como um arquivo HTML e também oferece salas online para acompanhar combates e enviar iniciativas.

## Funcionalidades

- Organizador de iniciativa com turnos, rodadas, troca de posições, retratos, pontos de vida e condições.
- Fichas de personagem com edição visual, duplicação e backup em JSON.
- Salas online com convite. Jogadores podem informar a iniciativa ou rolar com bônus e vantagem, acompanhar o combate e consultar alvos de forma independente.
- Controle do combate pelo mestre e sincronização do estado público em tempo real. As anotações permanecem no navegador do mestre, e os PV exatos são compartilhados apenas para personagens jogadores.

## Tecnologias

HTML, CSS e JavaScript sem framework. O modo local usa `localStorage`. As salas usam Firebase Authentication e Firebase Realtime Database com o SDK Web carregado por CDN. O Firebase Hosting serve os arquivos estáticos. O projeto usa Realtime Database como banco.

## Desenvolvimento local

### Combate e fichas no navegador

Clone o repositório e abra `index.html` no navegador. Esse modo funciona direto com os arquivos do projeto e dispensa `npm install`, `npm ci` e Node.js.

```sh
git clone https://github.com/YlanMoura/Turnspire.git
cd Turnspire
```

O projeto dispensa manifesto e lockfile do npm. Se aparecer um `package-lock.json` após uma tentativa de instalação na sua máquina, confira `git status --short`. Um lockfile marcado com `??` é um arquivo local que você pode descartar.

### Salas multiplayer no emulador

Instale **Node.js 20 ou mais recente**, com npm, e **Java 21 ou mais recente** para o emulador do Realtime Database. Na pasta clonada, gere a prévia e inicie os emuladores. O `npx` baixa e executa a versão indicada da Firebase CLI na primeira execução, usando o cache do npm. No Windows, use `npx.cmd` se o PowerShell bloquear scripts.

```sh
node firebase/build.mjs --emulator
npx --yes firebase-tools@15.37.0 emulators:start --only hosting,auth,database --project demo-turnspire --config .firebase/turnspire-emulator.firebase.json
```

Abra [http://127.0.0.1:5000](http://127.0.0.1:5000/) e use **Sala online → Entrar como mestre de teste → Criar sala**. O botão **Abrir como jogador** abre o convite em outra aba. A prévia usa o projeto de demonstração e os emuladores locais.

## Firebase e build

O arquivo `firebase.json` descreve o Hosting, o Realtime Database e os emuladores. O código em `firebase/rules.mjs` gera as regras do banco. O build de teste gera a área `.firebase/turnspire-emulator-site/` e a configuração do emulador.

Para preparar um build de produção, use um projeto Firebase com o Hosting, um app Web, o Realtime Database e os provedores de autenticação **Google** e **Anônimo**. Copie `firebase/turnspire-live.example.json` para `.firebase/turnspire-live.json` e preencha os dois campos abaixo.

- `config` com a configuração pública do app Web, incluindo `databaseURL` da instância Realtime Database.
- `ownerEmail` com o e-mail da conta Google do mestre. O build usa esse valor nas regras. Mantenha o arquivo preenchido na pasta local ignorada pelo Git.

O campo `apiKey` desse SDK identifica o app cliente. As permissões de acesso são definidas pelas regras e pela autenticação. Credenciais de conta de serviço, chaves privadas e tokens ficam fora do código e dos arquivos do build.

```sh
node firebase/build.mjs
```

Esse comando gera `.firebase/turnspire-site/`, `.firebase/turnspire-live.firebase.json` e as regras correspondentes. A página de convite `sala.html` é gerada a partir dos painéis de combate e do formulário de iniciativa. O build gera arquivos locais.

## Validação

```sh
node firebase/build.mjs --emulator
node --check firebase/build.mjs
```

Para validar o fluxo online, inicie os emuladores, envie uma iniciativa pela aba do jogador e aceite na aba do mestre. Avance um turno e confirme que a aba do jogador acompanha a atualização. Confira também o modo local abrindo `index.html`.

## Colaboração

Parta da versão atual de `main`, crie uma branch para sua alteração e envie essa branch ao GitHub. Abra um Pull Request para `main` com uma descrição do que mudou e dos testes realizados. Use os emuladores para validar mudanças nas regras ou nos fluxos online antes de propor uma publicação.

## Publicação automática no Firebase Hosting

O workflow **Publicar Turnspire no Firebase Hosting** é disparado por pushes em `main`, incluindo merges de Pull Requests. Ele gera e valida o site antes de publicar em `turnspire-6782b.web.app`. O arquivo entregue à ação contém apenas a configuração de Hosting do site `turnspire-6782b`.

### Configuração inicial no GitHub e no Google Cloud

1. Em **Settings → Environments**, crie o ambiente `production`. Em **Deployment branches and tags**, selecione **Selected branches and tags**, adicione uma regra de branch para `main` e salve.
2. No [Google Cloud do projeto turnspire-6782b](https://console.cloud.google.com/iam-admin/serviceaccounts?project=turnspire-6782b), crie uma conta de serviço de publicação com as funções **Firebase Hosting Admin** (`roles/firebasehosting.admin`) e **API Keys Viewer** (`roles/serviceusage.apiKeysViewer`). Gere uma chave JSON e mantenha o arquivo fora da pasta do repositório. [Referência da ação de Hosting](https://github.com/FirebaseExtended/action-hosting-deploy/blob/main/docs/service-account.md)
3. Em **Environment secrets** do ambiente `production`, adicione `FIREBASE_SERVICE_ACCOUNT_TURNSPIRE_6782B` com o JSON da chave e `TURNSPIRE_BUILD_CONFIG` com o conteúdo de `.firebase/turnspire-live.json`. Cole esses valores diretamente na tela de secrets.
4. Depois de configurar os secrets, integre o Pull Request do workflow a `main`. Em **Actions**, abra a execução **Publicar Turnspire no Firebase Hosting** e confirme que **Preparar o build de produção**, **Validar os arquivos do site** e **Publicar no Hosting existente** passaram. O resultado estará no [Turnspire](https://turnspire-6782b.web.app/).
