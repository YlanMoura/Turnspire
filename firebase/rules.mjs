import { portraitLimit } from './combat-public.mjs';
import { nickPattern, playerEmailDomain } from './player-identity.mjs';

export function roomRules(ownerEmail) {
  const authenticated = 'auth != null';
  const host = `${authenticated} && auth.token.firebase.sign_in_provider === 'google.com' && auth.token.email_verified === true && auth.token.email === ${JSON.stringify(ownerEmail)}`;
  const ownsRoom = `${host} && root.child('rooms').child($room).child('owner').val() === auth.uid`;
  const emailPattern = playerEmailDomain.replaceAll('.', '\\.');
  const playerAccount = `${authenticated} && auth.token.firebase.sign_in_provider === 'password' && auth.token.email.matches(/^${nickPattern}@${emailPattern}$/)`;
  const guest = `${authenticated} && (auth.token.firebase.sign_in_provider === 'anonymous' || (${playerAccount}))`;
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
  const webp = String.raw`${stringUpTo(87407)} && newData.val().matches(/^data:image\/webp;base64,[A-Za-z0-9+\/=]+$/)`;
  const roomExists = "root.child('rooms').child($room).child('owner').exists()";
  const moderator = `${guest} && ${roomExists} && root.child('roomModerators').child($room).child(auth.uid).val() === true`;
  const targetId = "newData.child('target').val()";
  const binding = `root.child('rooms').child($room).child('characters').child($player).child(${targetId})`;
  const desk = "root.child('combatPublic').child($room)";
  const enrolled = "root.child('rooms').child($room).child('characters').child($player).child($character).isString()";
  const personalAccess = `${guest} && ${roomExists} && auth.uid === $player && ${enrolled}`;
  const ownAction = `newData.child('kind').val() === 'self' && ${targetId}.matches(/^[a-f0-9]{32}$/) && ${binding}.isString() && ${desk}.child('combatants').child('c' + ${binding}.val()).child('type').val() === 'player' && (!newData.hasChild('endTurn') || (root.child('rooms').child($room).child('allowEndTurn').val() === true && ${desk}.child('activeId').val() === 'c' + ${binding}.val() && ${desk}.child('cursor').val() === newData.child('endTurn').val()))`;
  const kind = (value) => `newData.parent().child('kind').val() === '${value}'`;
  const edits = [kind('self'), kind('edit'), kind('add')].join(' || ');
  const modEdits = [kind('edit'), kind('add')].join(' || ');
  const decisions = ['accept', 'decline', 'insert'];
  const when = (allowed, condition) => ({ '.validate': `(${allowed}) && (${condition})` });
  const requiredTarget = ['self', 'edit', 'remove', 'focus', 'swap', 'accept', 'decline', 'insert']
    .map(value => `newData.child('kind').val() === '${value}'`).join(' || ');
  return {
    rules: {
      '.read': false,
      '.write': false,
      roomInspiration: {
        $room: {
          '.read': ownsRoom,
          $player: {
            $character: {
              '.read': personalAccess,
              '.write': `(${personalAccess}) || (${ownsRoom} && ${enrolled})`,
              '.validate': 'newData.isBoolean()',
            },
          },
        },
      },
      personalCombat: {
        $room: {
          $player: {
            $character: {
              '.read': personalAccess,
              '.write': personalAccess,
              notes: { '.validate': stringUpTo(4000) },
              tracker: {
                turn: {
                  action: { '.validate': 'newData.isBoolean()' },
                  bonus: { '.validate': 'newData.isBoolean()' },
                  reaction: { '.validate': 'newData.isBoolean()' },
                  movement: integer(0, 10000),
                  maxMovement: integer(0, 10000),
                  $other: { '.validate': false },
                },
                dice: {
                  type: { '.validate': "newData.isString() && newData.val().matches(/^d(4|6|8|10|12|20)$/)" },
                  current: integer(0, 99),
                  max: integer(0, 99),
                  $other: { '.validate': false },
                },
                cursor: {
                  cycle: { '.validate': stringUpTo(80) },
                  round: integer(0, maxInteger),
                  start: integer(0, maxInteger),
                  $other: { '.validate': false },
                },
                observed: {
                  revision: integer(0, maxInteger),
                  hp: integer(0, maxInteger),
                  tempHp: integer(0, 999999),
                  effects: { '.validate': stringUpTo(2000) },
                  $other: { '.validate': false },
                },
                resources: {
                  $slot: {
                    '.validate': "$slot.matches(/^r([0-9]|1[0-9]|2[0-3])$/) && newData.hasChildren(['name','current','max','order','color','recovery','display']) && newData.child('current').val() <= newData.child('max').val()",
                    name: { '.validate': `${stringUpTo(32)} && newData.val().length > 0` },
                    current: integer(0, 999),
                    max: integer(1, 999),
                    order: integer(0, 23),
                    color: { '.validate': 'newData.isString() && newData.val().matches(/^#[A-Fa-f0-9]{6}$/)' },
                    description: { '.validate': stringUpTo(300) },
                    icon: { '.validate': "newData.isString() && newData.val().matches(/^(|star|focus|ward|spark)$/)" },
                    recovery: { '.validate': "newData.isString() && newData.val().matches(/^(manual|turn|round|short|long)$/)" },
                    display: { '.validate': "newData.isString() && newData.val().matches(/^(dots|segments|bar|number)$/)" },
                    $other: { '.validate': false },
                  },
                },
                history: {
                  $row: {
                    '.validate': "$row.matches(/^([0-9]|1[0-9])$/) && newData.hasChildren(['id','round','label'])",
                    id: { '.validate': stringUpTo(50) },
                    round: integer(1, maxInteger),
                    label: { '.validate': stringUpTo(100) },
                    slot: { '.validate': "newData.isString() && newData.val().matches(/^r([0-9]|1[0-9]|2[0-3])$/)" },
                    before: integer(0, 999),
                    after: integer(0, 999),
                    $other: { '.validate': false },
                  },
                },
                $other: { '.validate': false },
              },
              conditionNotes: {
                $label: {
                  '.validate': '$label.matches(/^[a-f0-9]{2,192}$/)',
                  description: { '.validate': stringUpTo(300) },
                  source: { '.validate': stringUpTo(80) },
                  note: { '.validate': stringUpTo(300) },
                  $other: { '.validate': false },
                },
              },
              $other: { '.validate': false },
            },
          },
        },
      },
      playerAccounts: {
        '.read': host,
        $player: {
          '.write': `${playerAccount} && auth.uid === $player && newData.exists()`,
          '.validate': `newData.isString() && auth.token.email === newData.val() + '@${playerEmailDomain}'`,
        },
      },
      playerProfiles: {
        $player: {
          '.read': `(${host}) || (${playerAccount} && auth.uid === $player)`,
          '.write': `${playerAccount} && auth.uid === $player`,
          character: {
            '.validate': "newData.hasChild('name')",
            name: { '.validate': `${stringUpTo(32)} && newData.val().length > 0` },
            hpMax: integer(1, 999999),
            armorClass: integer(0, 999),
            token: { '.validate': webp },
            $other: { '.validate': false },
          },
          bonus: integer(-20, 50),
          $other: { '.validate': false },
        },
      },
      roomPresence: {
        $room: {
          '.read': ownsRoom,
          $player: {
            $connection: {
              '.write': `${guest} && auth.uid === $player && (!newData.exists() || ${roomExists})`,
              '.validate': '$connection.matches(/^[a-f0-9]{32}$/) && newData.val() === true',
            },
          },
        },
      },
      roomModerators: {
        $room: {
          '.read': ownsRoom,
          $player: {
            '.read': `${guest} && ${roomExists} && auth.uid === $player`,
            '.write': ownsRoom,
            '.validate': 'newData.val() === true',
          },
        },
      },
      roomStaff: {
        $room: {
          '.read': `(${ownsRoom}) || (${moderator})`,
          '.write': ownsRoom,
        },
      },
      roomActions: {
        $room: {
          '.read': ownsRoom,
          $player: {
            '.read': `${guest} && ${roomExists} && auth.uid === $player`,
            '.write': `(${ownsRoom}) || (${guest} && ${roomExists} && auth.uid === $player && newData.child('status').val() === 'pending' && newData.child('time').val() >= now - 10000 && newData.child('time').val() <= now && (!data.exists() || data.child('status').val() === 'applied' || data.child('status').val() === 'rejected' || data.child('time').val() < now - 120000) && ((${ownAction}) || ((${moderator}) && newData.child('kind').val() !== 'self')))`,
            '.validate': `newData.hasChildren(['id','time','status']) && ((newData.child('status').val() === 'applied' || newData.child('status').val() === 'rejected') || (newData.hasChild('kind') && (!(${requiredTarget}) || newData.hasChild('target')) && (!(${decisions.map(value => `newData.child('kind').val() === '${value}'`).join(' || ')}) || newData.hasChild('submission')) && (newData.child('kind').val() !== 'swap' || newData.hasChild('other')) && (newData.child('kind').val() !== 'add' || newData.hasChildren(['name','initiative','type']))))`,
            id: { '.validate': 'newData.isString() && newData.val().matches(/^[a-f0-9]{32}$/)' },
            time: integer(0, maxInteger),
            status: { '.validate': "newData.val().matches(/^(pending|processing|applied|rejected)$/)" },
            kind: { '.validate': "newData.isString() && newData.val().matches(/^(self|edit|add|remove|focus|swap|next|prev|round|sort|clear|accept|decline|insert|toggle|reset)$/)" },
            target: when(['self', 'edit', 'remove', 'focus', 'swap', 'accept', 'decline', 'insert'].map(kind).join(' || '), `${stringUpTo(700)} && newData.val().length > 0`),
            other: when(kind('swap'), `${stringUpTo(700)} && newData.val().length > 0`),
            submission: when(decisions.map(kind).join(' || '), "newData.isString() && newData.val().matches(/^[a-f0-9]{32}$/)"),
            name: when(edits, `${stringUpTo(32)} && newData.val().length > 0`),
            initiative: when(edits, integer(-999, 999)['.validate']),
            type: when(modEdits, "newData.val() === 'player' || newData.val() === 'enemy' || newData.val() === 'npc'"),
            notes: when(modEdits, stringUpTo(1500)),
            hp: when(edits, integer(0, 999999)['.validate']),
            hpMax: when(edits, integer(0, 999999)['.validate']),
            tempHp: when(kind('self'), integer(0, 999999)['.validate']),
            armorClass: when(kind('self'), integer(-1, 999)['.validate']),
            endTurn: when(kind('self'), `${stringUpTo(80)} && newData.val().length > 0`),
            hpDelta: when(kind('self'), `${integer(-999999, 999999)['.validate']} && newData.val() !== 0 && !newData.parent().hasChild('conditionChange')`),
            amount: when("newData.parent().child('status').val() === 'applied'", integer(0, 999999)['.validate']),
            conditionChange: {
              ...when(kind('self'), "newData.hasChildren(['label','color','active'])"),
              label: { '.validate': `${stringUpTo(24)} && newData.val().length > 0` },
              color: { '.validate': 'newData.isString() && newData.val().matches(/^#[A-Fa-f0-9]{6}$/)' },
              active: { '.validate': 'newData.isBoolean()' },
              mode: { '.validate': "newData.isString() && newData.val().matches(/^(manual|indefinite|round|start|end)$/)" },
              rounds: integer(1, 999),
              intensity: integer(0, 999),
              untilTarget: { '.validate': stringUpTo(700) },
              icon: { '.validate': "newData.isString() && newData.val().matches(/^(|star|focus|ward|spark)$/)" },
              concentration: { '.validate': 'newData.isBoolean()' },
              $other: { '.validate': false },
            },
            healthStatus: when(edits, "newData.isString() && newData.val().matches(/^(auto|healthy|bloodied|dying|stable)$/)"),
            token: when(edits, String.raw`${stringUpTo(87407)} && (newData.val() === '' || newData.val().matches(/^data:image\/webp;base64,[A-Za-z0-9+\/=]+$/))`),
            effects: {
              ...when(edits, 'newData.hasChildren()'),
              $position: {
                '.validate': "$position.matches(/^([0-2]?[0-9]|3[01])$/) && newData.hasChildren(['label','color'])",
                label: { '.validate': `${stringUpTo(24)} && newData.val().length > 0` },
                color: { '.validate': 'newData.isString() && newData.val().matches(/^#[A-Fa-f0-9]{6}$/)' },
                $other: { '.validate': false },
              },
            },
            clearEffects: when(edits, 'newData.val() === true'),
            $other: { '.validate': false },
          },
        },
      },
      combatPublic: {
        $room: {
          '.read': `(${ownsRoom}) || (${guest} && root.child('rooms').child($room).child('owner').exists())`,
          '.write': ownsRoom,
          '.validate': "newData.hasChildren(['version','round','turn','activeId'])",
          version: { '.validate': 'newData.val() === 1' },
          round: integer(1, maxInteger),
          turn: integer(1, maxInteger),
          activeId: { '.validate': stringUpTo(700) },
          cycle: { '.validate': stringUpTo(80) },
          cursor: { '.validate': stringUpTo(80) },
          roundTick: integer(0, maxInteger),
          revision: integer(1, maxInteger),
          completed: {
            $position: { '.validate': `$position.matches(/^[0-9]+$/) && ${stringUpTo(700)}` },
          },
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
              healthMode: { '.validate': "newData.parent().child('type').val() === 'player' && (newData.val() === '' || newData.val().matches(/^(auto|healthy|bloodied|dying|stable)$/))" },
              hp: { '.validate': `${integer(0, maxInteger)['.validate']} && newData.parent().child('type').val() === 'player' && newData.val() <= newData.parent().child('hpMax').val()` },
              hpMax: { '.validate': `${integer(1, maxInteger)['.validate']} && newData.parent().child('type').val() === 'player'` },
              tempHp: { '.validate': `${integer(1, 999999)['.validate']} && newData.parent().child('type').val() === 'player'` },
              armorClass: { '.validate': `${integer(0, 999)['.validate']} && newData.parent().child('type').val() === 'player'` },
              turnStarts: integer(0, maxInteger),
              turnEnds: integer(0, maxInteger),
              token: { '.validate': String.raw`${stringUpTo(portraitLimit)} && newData.val().matches(/^data:image\/[A-Za-z0-9.+-]+;base64,[A-Za-z0-9+\/=]+$/)` },
              effects: {
                '.validate': 'newData.hasChildren()',
                $position: {
                  '.validate': "$position.matches(/^[0-9]+$/) && newData.hasChildren(['label','color'])",
                  label: { '.validate': `${stringUpTo(24)} && newData.val().length > 0` },
                  color: { '.validate': 'newData.isString() && newData.val().matches(/^#[A-Fa-f0-9]{6}$/)' },
                  mode: { '.validate': "newData.isString() && newData.val().matches(/^(manual|indefinite|round|start|end)$/)" },
                  duration: integer(0, maxInteger),
                  untilTarget: { '.validate': stringUpTo(700) },
                  icon: { '.validate': "newData.isString() && newData.val().matches(/^(star|focus|ward|spark)$/)" },
                  intensity: integer(0, 999),
                  concentration: { '.validate': 'newData.isBoolean()' },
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
          allowEndTurn: {
            '.read': `${guest} && ${roomExists}`,
            '.write': ownsRoom,
            '.validate': 'newData.isBoolean()',
          },
          characters: {
            '.write': ownsRoom,
            $player: {
              '.read': `${guest} && ${roomExists} && auth.uid === $player`,
              $character: { '.validate': `$character.matches(/^[a-f0-9]{32}$/) && ${stringUpTo(699)} && newData.val().matches(/^sala-[A-Za-z0-9_-]+$/)` },
            },
          },
          submissions: {
            '.read': moderator,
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
