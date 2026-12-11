// Reviews a finished game away from the page, so the replay never stutters
// while the bot thinks. The page sends each turn to look at, as the game
// before it and after it; back comes Bot.reviewTurn's verdict.
importScripts('game.js', 'bot.js');

self.onmessage = ({ data }) => {
  const { id, before, after, timeLimit } = data;
  const start = new CheckersGame();
  start.restore(before);
  const end = new CheckersGame();
  end.restore(after);
  let result = null;
  try {
    result = Bot.reviewTurn(start, end, { timeLimit });
  } catch (e) {
    result = null; // a turn that can't be judged is just left alone
  }
  self.postMessage({ id, result });
};
