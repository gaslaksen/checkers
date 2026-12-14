// The game review: the bot's verdict on a turn already played. The best
// move costs nothing, and a missed jump or a piece left hanging is caught.

const assert = require('assert');
const { Bot, CheckersGame, RED, BLACK, emptyGame, put } = require('./helpers');

// Plays `move` on a copy of `game` and asks how much it gave away.
function review(game, move) {
  const after = game.clone();
  after.move(move);
  const result = Bot.reviewTurn(game, after, { timeLimit: 400 });
  return { ...result, lost: result.bestScore - result.playedScore };
}

// Red can jump the black piece at (4,3), and nothing can jump back.
function jumpOnOffer() {
  const game = emptyGame();
  put(game, 5, 2, RED);
  put(game, 6, 7, RED);
  put(game, 4, 3, BLACK);
  put(game, 3, 2, BLACK);
  put(game, 0, 1, BLACK);
  game.turn = RED;
  return game;
}

module.exports = {
  'the best move gives nothing away'() {
    const game = jumpOnOffer();
    const jump = game.legalMoves().find((m) => m.capture);
    const result = review(game, jump);
    assert.strictEqual(result.lost, 0);
    assert.strictEqual(result.bestCaptures, 1);
  },

  'a missed jump is caught, with the jump as the better move'() {
    const game = jumpOnOffer();
    const quiet = game.legalMoves().find((m) => !m.capture && m.from[0] === 6);
    const result = review(game, quiet);
    assert(result.lost >= 200, `gave away ${result.lost}`);
    assert.deepStrictEqual(result.best.hops.map((h) => [h.from, h.to]), [[[5, 2], [3, 4]]]);
  },

  'a piece left open to a jump is noticed'() {
    // From the opening: red steps forward, black answers, red walks into it.
    const game = new CheckersGame();
    const play = (from, to) => game.move(game.legalMoves().find((m) => `${m.from}` === `${from}` && `${m.to}` === `${to}`));
    play([5, 6], [4, 5]);
    play([2, 7], [3, 6]);
    const blunder = game.legalMoves().find((m) => `${m.from}` === '4,5' && `${m.to}` === '3,4');
    const result = review(game, blunder);
    assert(result.lost >= 150, `gave away ${result.lost}`);
    assert.strictEqual(result.threatened, true);
  },

  'already winning: a slower win is no blunder'() {
    // Two red kings against one black piece, which red can take at once.
    const game = emptyGame();
    put(game, 4, 3, RED, { king: true });
    put(game, 7, 0, RED, { king: true });
    put(game, 3, 2, BLACK);
    game.turn = RED;
    const slow = game.legalMoves().find((m) => !m.capture && `${m.from}` === '7,0');
    const result = review(game, slow);
    assert.strictEqual(result.bestChance, 1, 'taking it wins at once');
    assert(result.playedScore >= 100, `still a piece or more ahead: ${result.playedScore}`);
  },

  'winning chances: even is a half, a piece up is better, a forced win certain'() {
    assert.strictEqual(Bot.winChance(0), 0.5);
    assert(Bot.winChance(100) > 0.6 && Bot.winChance(100) < 0.7);
    assert.strictEqual(Bot.winChance(Bot.WIN + 3), 1);
    assert.strictEqual(Bot.winChance(-Bot.WIN), 0);
  },

  'the better move, power-up and all, can be played out on the board'() {
    // Positions mid-game, with power-ups in hand on both sides.
    for (let round = 0; round < 12; round++) {
      const game = new CheckersGame();
      for (let ply = 0; ply < 10 + round * 2 && !game.over; ply++) {
        const moves = game.legalMoves();
        if (!moves.length) break;
        game.move(moves[(ply * 7 + round) % moves.length]);
        for (const color of [RED, BLACK]) {
          // Take the first on offer, or turn it down when that tier is full.
          while (game.pendingReward(color)) {
            if (!game.chooseReward(color, game.pendingReward(color).options[0])) game.chooseReward(color, null);
          }
        }
      }
      if (game.over) continue;
      for (const id of ['push', 'swap', 'freeze', 'crown']) game.inventory[game.turn][id] = 1;
      const after = game.clone();
      const [anyMove] = after.legalMoves();
      if (!anyMove) continue;
      after.move(anyMove);
      const result = Bot.reviewTurn(game, after, { timeLimit: 150 });
      if (!result) continue;
      const replay = game.clone();
      if (result.best.action) assert(replay.useAbility(result.best.action), 'the power-up is legal');
      for (const hop of result.best.hops) assert(replay.move(hop), 'each hop is legal');
    }
  },

  'only one thing to do: nothing to judge'() {
    const game = emptyGame();
    put(game, 7, 0, RED);
    put(game, 0, 7, BLACK);
    game.turn = RED;
    const [only] = game.legalMoves();
    const after = game.clone();
    after.move(only);
    assert.strictEqual(Bot.reviewTurn(game, after), null);
  },
};
