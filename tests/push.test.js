// Push is the same for everyone: the bot never gets a push you wouldn't get
// in its place, and every push, the bot's included, shoves a piece straight
// away from one of the pusher's pieces right next to it. It never pulls.

const assert = require('assert');
const { RED, BLACK, emptyGame, put, botTurn, engine } = require('./helpers');
const { ABILITY_IDS, opponent } = engine;

// A dice roll that comes out the same every run, so a failure can be
// looked at again.
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A made-up position: pieces scattered over the dark squares, some kings.
function randomGame(seed) {
  const roll = dice(seed);
  const game = emptyGame();
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if ((r + c) % 2 === 0 || roll() > 0.45) continue;
      const color = roll() < 0.5 ? RED : BLACK;
      // A regular piece is never already on the row where it'd be crowned.
      const crownRow = color === RED ? 0 : SIZE - 1;
      put(game, r, c, color, { king: r === crownRow || roll() < 0.2 });
    }
  }
  return game;
}

// The same position seen from the other side of the board, with the
// colours swapped: what the bot sees when you'd see the original.
const flip = ([r, c]) => [SIZE - 1 - r, SIZE - 1 - c];
function mirrored(game) {
  const other = emptyGame();
  game.forEachPiece(RED, (p, r, c) => put(other, ...flip([r, c]), BLACK, { king: p.king }));
  game.forEachPiece(BLACK, (p, r, c) => put(other, ...flip([r, c]), RED, { king: p.king }));
  return other;
}

// Every use of an ability open to `color`, written as text for comparing.
function uses(game, color, ability, turnAround = false) {
  game.turn = color;
  game.inventory[color][ability] = 1;
  const at = (pos) => (pos ? (turnAround ? flip(pos) : pos).join(',') : '-');
  return game.abilityActions(ability).map((a) => `${at(a.select)}>${at(a.dest)}`).sort();
}

// Checks one push: whose pieces they are, and that it goes straight away.
function checkPush(game, color, { select, dest }) {
  const [sr, sc] = select;
  const [dr, dc] = dest;
  const pushed = game.board[sr][sc];
  assert(pushed && pushed.color === opponent(color), 'it pushes an enemy piece');
  assert.strictEqual(Math.abs(dr - sr), 1, 'one square');
  assert.strictEqual(Math.abs(dc - sc), 1, 'one square');
  const [pr, pc] = [2 * sr - dr, 2 * sc - dc]; // the square on the far side
  const pusher = game.board[pr]?.[pc];
  assert(pusher && pusher.color === color, `a ${color} piece right next to it, on the far side`);
  // Further from the pusher afterwards, never closer.
  const gap = (r, c) => Math.max(Math.abs(r - pr), Math.abs(c - pc));
  assert(gap(dr, dc) > gap(sr, sc), 'pushed away, not pulled');
}

module.exports = {
  'the bot gets exactly the pushes you would in its place'() {
    for (let seed = 1; seed <= 400; seed++) {
      const game = randomGame(seed);
      const yours = uses(game, RED, 'push');
      const bots = uses(mirrored(game), BLACK, 'push', true);
      assert.deepStrictEqual(bots, yours, `position ${seed}`);
    }
  },

  'every power-up is the same for both sides'() {
    for (const ability of ABILITY_IDS) {
      for (let seed = 1; seed <= 120; seed++) {
        const game = randomGame(seed);
        const yours = uses(game, RED, ability);
        const bots = uses(mirrored(game), BLACK, ability, true);
        assert.deepStrictEqual(bots, yours, `${ability}, position ${seed}`);
      }
    }
  },

  'every push goes straight away from a piece right next to it'() {
    let checked = 0;
    for (let seed = 1; seed <= 400; seed++) {
      for (const color of [RED, BLACK]) {
        const game = randomGame(seed);
        game.turn = color;
        game.inventory[color].push = 1;
        for (const action of game.abilityActions('push')) {
          checkPush(game, color, action);
          checked++;
        }
      }
    }
    assert(checked > 200, `checked ${checked} pushes`);
  },

  'the bot never pulls in a real game'() {
    let pushes = 0;
    for (let round = 1; round <= 20; round++) {
      const game = new engine.CheckersGame();
      const realUse = game.useAbility.bind(game);
      game.useAbility = (action) => {
        if (action.ability === 'push') {
          checkPush(game, game.turn, action);
          pushes++;
        }
        return realUse(action);
      };
      for (let ply = 0; ply < 80 && !game.over; ply++) {
        // Both sides always have a Push to use, so there are plenty to check.
        if (game.tierCount(game.turn, 'common') < 3) game.inventory[game.turn].push = 1;
        botTurn(game, 'normal');
      }
    }
    assert(pushes > 10, `the bot pushed ${pushes} times`);
  },
};
