import { portraitLimit } from './combat-public.mjs';

export function roomRules(ownerEmail) {
  const authenticated = 'auth != null';
  const host = `${authenticated} && auth.token.firebase.sign_in_provider === 'google.com' && auth.token.email_verified === true && auth.token.email === ${JSON.stringify(ownerEmail)}`;
  const ownsRoom = `${host} && root.child('rooms').child($room).child('owner').val() === auth.uid`;
  const guest = `${authenticated} && auth.token.firebase.sign_in_provider === 'anonymous'`;
  const submitting = `${guest} && auth.uid === $player && root.child('rooms').child($room).child('open').val() === true && newData.child('status').val() === 'pending' && (!data.exists() || data.child('status').val() === 'declined')`;
  const roll = (field) => `newData.child('${field}').val()`;
  const mode = roll('mode');
  const first = roll('die1');
  const second = roll('die2');
  const bonus = roll('bonus');
  const total = roll('total');
  const validTotal = [
    `(${mode} === 'manual' && ${first} === 0 && ${second} === 0 && ${bonus} === 0)`,
    `(${mode} === 'normal' && ${first} > 0 && ${second} === 0 && ${total} === ${first} + ${bonus})`,
    `(${mode} === 'advantage' && ${first} > 0 && ${second} > 0 && ((${first} >= ${second} && ${total} === ${first} + ${bonus}) || (${first} < ${second} && ${total} === ${second} + ${bonus})))`
  ].join(' || ');
  const integer = (min, max) => ({ '.validate': `newData.isNumber() && newData.val() >= ${min} && newData.val() <= ${max} && newData.val() % 1 === 0` });
  const maxInteger = Number.MAX_SAFE_INTEGER;
  const stringUpTo = (length) => `newData.isString() && newData.val().length <= ${length}`;
  return {
    rules: {
      '.read': false,
      '.write': false,
      combatPublic: {
        $room: {
          '.read': `(${ownsRoom}) || (${guest} && root.child('rooms').child($room).child('owner').exists())`,
          '.write': ownsRoom,
          '.validate': "newData.hasChildren(['version','round','turn','activeId'])",
          version: { '.validate': 'newData.val() === 1' },
          round: integer(1, maxInteger),
          turn: integer(1, maxInteger),
          activeId: { '.validate': stringUpTo(700) },
          order: {
            '.validate': 'newData.hasChildren()',
            $position: { '.validate': `$position.matches(/^[0-9]+$/) && ${stringUpTo(700)}` },
          },
          combatants: {
            '.validate': 'newData.hasChildren()',
            $id: {
              '.validate': "$id.length <= 700 && newData.hasChildren(['name','initiative','type','healthStatus']) && (newData.child('type').val() === 'player' || (!newData.child('hp').exists() && !newData.child('hpMax').exists()))",
              name: { '.validate': `${stringUpTo(32)} && newData.val().length > 0` },
              initiative: { '.validate': 'newData.isNumber()' },
              type: { '.validate': "newData.val() === 'player' || newData.val() === 'enemy' || newData.val() === 'npc'" },
              healthStatus: { '.validate': "newData.val() === '' || newData.val() === 'healthy' || newData.val() === 'bloodied' || newData.val() === 'dying' || newData.val() === 'stable'" },
              hp: { '.validate': `${integer(0, maxInteger)['.validate']} && newData.parent().child('type').val() === 'player' && newData.val() <= newData.parent().child('hpMax').val()` },
              hpMax: { '.validate': `${integer(1, maxInteger)['.validate']} && newData.parent().child('type').val() === 'player'` },
              token: { '.validate': String.raw`${stringUpTo(portraitLimit)} && newData.val().matches(/^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+\/=]+$/)` },
              effects: {
                '.validate': 'newData.hasChildren()',
                $position: {
                  '.validate': "$position.matches(/^[0-9]+$/) && newData.hasChildren(['label','color'])",
                  label: { '.validate': `${stringUpTo(24)} && newData.val().length > 0` },
                  color: { '.validate': 'newData.isString() && newData.val().matches(/^#[A-Fa-f0-9]{6}$/)' },
                  $other: { '.validate': false },
                },
              },
              $other: { '.validate': false },
            },
          },
          $other: { '.validate': false },
        },
      },
      rooms: {
        $room: {
          '.read': ownsRoom,
          '.write': `(${host} && !data.exists() && newData.child('owner').val() === auth.uid && !newData.child('submissions').exists() && $room.matches(/^[a-f0-9]{32}$/)) || (${ownsRoom} && !newData.exists())`,
          '.validate': "newData.hasChildren(['owner','open'])",
          owner: { '.validate': 'newData.isString() && newData.val() === auth.uid' },
          open: {
            '.read': `${guest} && data.exists()`,
            '.write': `${ownsRoom} && newData.exists()`,
            '.validate': 'newData.isBoolean()',
          },
          submissions: {
            '.write': `${ownsRoom} && !newData.exists()`,
            $player: {
              '.read': `${guest} && auth.uid === $player`,
              '.write': `(${submitting}) || (${ownsRoom} && data.exists())`,
              '.validate': `newData.hasChildren(['id','name','mode','die1','die2','bonus','total','status','timestamp']) && (${validTotal})`,
              id: { '.validate': 'newData.isString() && newData.val().matches(/^[a-f0-9]{32}$/)' },
              name: { '.validate': 'newData.isString() && newData.val().length > 0 && newData.val().length <= 32' },
              mode: { '.validate': "newData.val() === 'manual' || newData.val() === 'normal' || newData.val() === 'advantage'" },
              die1: integer(0, 20),
              die2: integer(0, 20),
              bonus: integer(-20, 50),
              total: integer(-20, 99),
              status: { '.validate': "newData.val() === 'pending' || newData.val() === 'accepted' || newData.val() === 'declined'" },
              timestamp: { '.validate': 'newData.isNumber() && newData.val() <= now' },
              $other: { '.validate': false },
            },
          },
          $other: { '.validate': false },
        },
      },
    },
  };
}
