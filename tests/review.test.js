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
