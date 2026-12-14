// Special tiles: teleport pads, traps and mystery boxes that turn up during
// a game, glow for a turn first, then do their thing, and the bot and every
// copy of the game keep track of them.

const assert = require('assert');
const { Bot, CheckersGame, RED, BLACK, emptyGame, put, botTurn, engine } = require('./helpers');
const { TILE_FIRST, TILE_EVERY, TILE_LIFE } = engine;

// A position with tiles switched on, and a tile placed by hand.
function withTile(game, kind, at, extra = {}) {
  game.tilesOn = true;
  game.tiles.push({ id: game.tiles.length + 1, kind, at, armed: true, life: TILE_LIFE, ...extra });
  return game;
}

const step = (game, from, to) => {
  const move = game.legalMoves().find((m) => `${m.from}` === `${from}` && `${m.to}` === `${to}`);
  assert(move, `${from} to ${to} is legal`);
  return game.move(move);
};

module.exports = {
  'tiles turn up only when switched on, glowing first'() {
    const off = new CheckersGame();
    for (let i = 0; i < 30; i++) off.tickTiles();
    assert.strictEqual(off.tiles.length, 0, 'none when off');

    const on = new CheckersGame();
    on.tilesOn = true;
    for (let i = 0; i < TILE_FIRST - 1; i++) on.tickTiles();
    assert.strictEqual(on.tiles.length, 0, 'not straight away');
    on.tickTiles();
    assert(on.tiles.length >= 1, 'then one turns up');
    assert(on.tiles.every((t) => !t.armed), 'glowing, not working yet');
    on.tickTiles();
    assert(on.tiles.every((t) => t.armed), 'working a turn later');
  },

  'never more than three at once, and old ones fade'() {
    const game = new CheckersGame();
    game.tilesOn = true;
    let most = 0;
    for (let i = 0; i < 200; i++) {
      game.tickTiles();
      const groups = new Set(game.tiles.map((t) => t.link ?? t.id)).size;
      most = Math.max(most, groups);
      for (const t of game.tiles) assert(t.life <= TILE_LIFE);
    }
    assert(most <= 3, `at most three: saw ${most}`);
    assert(most >= 2, 'more than one at times');
  },

  'a teleport pad sends a piece to its partner'() {
    const game = withTile(emptyGame(), 'teleport', [4, 3], { link: 9 });
    withTile(game, 'teleport', [3, 6], { link: 9 });
    put(game, 5, 2, RED);
    put(game, 0, 1, BLACK);
    game.turn = RED;
    const result = step(game, [5, 2], [4, 3]);
    assert.strictEqual(result.tile.kind, 'teleport');
    assert.strictEqual(game.board[4][3], null);
    assert.strictEqual(game.board[3][6].color, RED, 'it came out of the other pad');
    assert.strictEqual(game.tiles.length, 2, 'pads stay for the next one');
  },

  'no teleport when someone is on the other pad'() {
    const game = withTile(emptyGame(), 'teleport', [4, 3], { link: 9 });
    withTile(game, 'teleport', [3, 6], { link: 9 });
    put(game, 5, 2, RED);
    put(game, 3, 6, BLACK);
    game.turn = RED;
    const result = step(game, [5, 2], [4, 3]);
    assert.strictEqual(result.tile, null);
    assert.strictEqual(game.board[4][3].color, RED);
  },

  'a glowing tile does nothing yet'() {
    const game = withTile(emptyGame(), 'trap', [4, 3], { armed: false });
    put(game, 5, 2, RED);
    put(game, 0, 1, BLACK);
    game.turn = RED;
    assert.strictEqual(step(game, [5, 2], [4, 3]).tile, null);
    assert(!game.board[4][3].stuck);
  },

  'a trap holds a piece through its next turn, then lets go'() {
    const game = withTile(emptyGame(), 'trap', [4, 3]);
    put(game, 5, 2, RED);
    put(game, 6, 7, RED);
    put(game, 0, 1, BLACK);
    game.turn = RED;
    step(game, [5, 2], [4, 3]);
    assert.strictEqual(game.tiles.length, 0, 'it springs once');
    step(game, [0, 1], [1, 0]); // black
    assert(!game.legalMoves().some((m) => `${m.from}` === '4,3'), 'stuck on its next turn');
    step(game, [6, 7], [5, 6]);
    step(game, [1, 0], [2, 1]);
    assert(game.legalMoves().some((m) => `${m.from}` === '4,3'), 'free the turn after');
  },

  'pushed onto a trap: stuck on its own next turn'() {
    const game = withTile(emptyGame(), 'trap', [3, 4]);
    put(game, 5, 2, BLACK); // the pusher
    put(game, 4, 3, RED); // pushed up and right, onto the trap
    put(game, 6, 7, RED);
    put(game, 0, 1, BLACK);
    game.turn = BLACK;
    game.inventory[BLACK].push = 1;
    const result = game.useAbility({ ability: 'push', select: [4, 3], dest: [3, 4] });
    assert(result && result.tiles.some((t) => t.kind === 'trap'));
    step(game, [0, 1], [1, 0]); // black's move after the push
    assert(!game.legalMoves().some((m) => `${m.from}` === '3,4'), 'stuck on red’s turn');
  },

  'a mystery box offers a power-up'() {
    const game = withTile(emptyGame(), 'box', [4, 3]);
    put(game, 5, 2, RED);
    put(game, 0, 1, BLACK);
    game.turn = RED;
    const result = step(game, [5, 2], [4, 3]);
    assert.strictEqual(result.tile.kind, 'box');
    const offer = game.pendingReward(RED);
    assert(offer && offer.options.length === 2, 'a choice of two');
    assert.strictEqual(game.tiles.length, 0, 'the box is used up');
  },

  'tiles go with the game: copies, saves, and an older save without them'() {
    const game = withTile(new CheckersGame(), 'box', [4, 1]);
    const copy = game.clone();
    copy.tiles[0].at[0] = 0;
    assert.strictEqual(game.tiles[0].at[0], 4, 'a copy can’t change the original');
    const restored = new CheckersGame();
    restored.restore(game.snapshot());
    assert.deepStrictEqual(restored.tiles, game.tiles);
    const old = game.snapshot();
    delete old.tiles;
    restored.restore(old);
    assert.deepStrictEqual(restored.tiles, []);
  },

  'the bot plays whole games with tiles about'() {
    let set = 0;
    for (let round = 0; round < 4; round++) {
      const game = new CheckersGame();
      game.tilesOn = true;
      for (let ply = 0; ply < 150 && !game.over; ply++) {
        const before = game.lastTile && game.lastTile.n;
        botTurn(game, 'normal');
        if (game.lastTile && game.lastTile.n !== before) set++;
      }
    }
    assert(set > 0, 'tiles were set off');
  },
};
