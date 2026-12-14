// Computer opponent: picks a whole turn using a minimax search with
// alpha-beta pruning. Difficulty controls how far it looks ahead, how often it
// settles for a worse move, and whether it uses abilities.

const Bot = (() => {
  // maxDepth: turns to look ahead. tolerance: picks randomly among moves this
  // close to the best. slipChance/slipTolerance: how often it settles for a
  // merely decent move, and how far from the best that can be.
  // randomChance: how often it plays a completely random move.
  const LEVELS = {
    // Only looks at its own move and often plays at random, but it does use
    // the abilities it earns.
    easy: { maxDepth: 1, tolerance: 40, randomChance: 0.3, abilities: true },
    // Looks two turns ahead, often settles for a decent move, and now and then
    // plays a random one.
    normal: {
      maxDepth: 2, tolerance: 5, slipChance: 0.35, slipTolerance: 50, randomChance: 0.08, abilities: true,
    },
    // Searches as deep as it can within the time limit, up to five turns ahead.
    hard: { maxDepth: 5, tolerance: 0, abilities: true, timeLimit: 700 },
    // Exactly Easy, for as long as it feels like being Easy. What happens
    // after that isn't in here — see the Too Easy Bot in main.js.
    tooeasy: { maxDepth: 1, tolerance: 40, randomChance: 0.3, abilities: true },
    // Randy does not think. Randy picks a square and sends it somewhere.
    randy: { random: true, abilities: true },
  };

  const MAN = 100;
  const KING = 160;
  const WIN = 100000;
  // What holding an unused ability is worth, so the bot only spends one when
  // doing so gains more than that.
  const TIER_VALUE = { common: 15, rare: 30, epic: 50 };
  // Points per square closer a king is to the nearest enemy piece, when ahead.
  const CHASE = 5;
  // With abilities there can be hundreds of first moves; after a shallow
  // search only the most promising ones are searched deeper.
  const ROOT_KEEP = 40;
  const TIMEOUT = Symbol('timeout');

  let deadline = Infinity;
  let nodes = 0;

  const captureCount = (hops) => hops.reduce((n, h) => n + (h.capture ? 1 : 0), 0);

  const randomOf = (list) => list[Math.floor(Math.random() * list.length)];

  // Every way the side to move can play a normal turn, as { hops, state }, with
  // captures first (better pruning). Multi-jumps may stop after any hop, so
  // each stopping point is its own option.
  function turns(game) {
    const out = [];
    collectTurns(game, [], out);
    return out.sort((a, b) => captureCount(b.hops) - captureCount(a.hops));
  }

  function collectTurns(game, prefix, out) {
    for (const move of game.legalMoves()) {
      const next = game.clone();
      const result = next.move(move);
      const hops = [...prefix, move];
      if (!result.continues) {
        settleRewards(next);
        out.push({ hops, state: next });
        continue;
      }
      const stopped = next.clone();
      stopped.endTurn();
      settleRewards(stopped);
      out.push({ hops, state: stopped });
      collectTurns(next, hops, out);
    }
  }

  // Inside the search, assume both players take the rewards they've earned —
  // otherwise a position with a choice waiting looks like one with no moves.
  function settleRewards(game) {
    for (const color of [RED, BLACK]) {
      let guard = 0;
      while (game.pendingReward(color) && guard++ < 8) {
        const choice = chooseReward(game, color);
        game.chooseReward(color, choice.ability, choice.replace || null);
      }
    }
  }

  // Options for the bot's actual turn: normal turns, plus (if allowed) each
  // ability use — a movement ability alone, or a pre-move ability followed by
  // each possible normal turn. A bot that doesn't use abilities still falls
  // back to a movement ability when it has no normal move at all.
  function rootOptions(game, useAbilities) {
    const options = turns(game).map((t) => ({ action: null, ...t }));
    if (!useAbilities && options.length) return options;

    const ids = useAbilities ? ABILITY_IDS : ABILITY_IDS.filter((id) => ABILITIES[id].kind === 'move');
    for (const id of ids) {
      for (const action of game.abilityActions(id)) {
        const g = game.clone();
        g.useAbility(action);
        if (g.turn !== game.turn || g.over || ABILITIES[id].kind === 'move') {
          options.push({ action, hops: [], state: g });
          continue;
        }
        for (const t of turns(g)) options.push({ action, ...t });
      }
    }
    return options;
  }

  // Static score of a position from `color`'s point of view.
  function evaluate(game, color) {
    let score = 0;
    const material = { [RED]: 0, [BLACK]: 0 };
    const kings = { [RED]: [], [BLACK]: [] };
    const all = { [RED]: [], [BLACK]: [] };
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const piece = game.board[r][c];
        if (!piece) continue;
        let value;
        if (piece.king) {
          value = KING;
          kings[piece.color].push([r, c]);
        } else {
          const advanced = piece.color === RED ? SIZE - 1 - r : r;
          value = MAN + advanced * 3;
          if (advanced === 0) value += 4; // guarding the back row
        }
        material[piece.color] += piece.king ? KING : MAN;
        all[piece.color].push([r, c]);
        if (r >= 2 && r <= 5 && c >= 2 && c <= 5) value += 4; // center control
        score += piece.color === color ? value : -value;
      }
    }
    score += finishBonus(color, material, kings, all) - finishBonus(opponent(color), material, kings, all);

    const enemy = opponent(color);
    for (const id of ABILITY_IDS) {
      const held = game.inventory[color][id] - game.inventory[enemy][id];
      score += held * TIER_VALUE[ABILITIES[id].tier];
    }
    return score;
  }

  // Helps the side that's ahead actually finish the game: it's rewarded for
  // trading pieces off (a lead matters more with fewer pieces left) and for
  // moving its kings close to the enemy's remaining pieces, instead of
  // shuffling around until the game is drawn.
  function finishBonus(color, material, kings, all) {
    const enemy = opponent(color);
    const lead = material[color] - material[enemy];
    if (lead < MAN / 2 || !all[enemy].length) return 0;

    const pieces = all[RED].length + all[BLACK].length;
    let bonus = Math.round((lead * (24 - pieces)) / 24);
    for (const [kr, kc] of kings[color]) {
      // Diagonal moves a king needs to reach the nearest enemy piece.
      let nearest = SIZE;
      for (const [er, ec] of all[enemy]) {
        nearest = Math.min(nearest, Math.max(Math.abs(kr - er), Math.abs(kc - ec)));
      }
      bonus += (SIZE - nearest) * CHASE;
    }
    return bonus;
  }

  // Score of `child` from the point of view of whoever moves in `parent`.
  // Usually the turn alternates, but a frozen player can have their turn skipped.
  function scoreFor(parent, child, depth, alpha, beta) {
    return child.turn === parent.turn
      ? negamax(child, depth, alpha, beta)
      : -negamax(child, depth, -beta, -alpha);
  }

  // Deeper in the search, only normal moves are considered (abilities already
  // in play, like shields and freezes, still apply).
  function negamax(game, depth, alpha, beta) {
    if ((++nodes & 1023) === 0 && Date.now() > deadline) throw TIMEOUT;

    // When a game ends, the side left to move is the loser. Scaling by depth
    // makes the bot prefer faster wins and slower losses.
    if (game.drawn) return 0;
    if (game.winner) return -(WIN + depth);
    if (depth === 0) return evaluate(game, game.turn);

    const options = turns(game);
    if (!options.length) return evaluate(game, game.turn); // only ability moves left

    let best = -Infinity;
    for (const t of options) {
      const score = scoreFor(game, t.state, depth - 1, alpha, beta);
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  // Scores each root option at a fixed depth. Options that can't come within
  // `tolerance` of the best are cut off early: their score is only an upper
  // bound, kept strictly below the cutoff so they're never mistaken for a
  // candidate. (Scores are integers.)
  function scoreOptions(game, options, depth, tolerance) {
    let best = -Infinity;
    return options.map((o) => {
      const floor = best - tolerance - 1;
      const score = scoreFor(game, o.state, depth - 1, floor, Infinity);
      if (score > best) best = score;
      return { ...o, score };
    });
  }

  // What each ability is worth to the bot when picking a reward. Roughly how
  // much a good player would want it, with the situation taken into account.
  function wantValue(game, color, ability) {
    const base = {
      sidestep: 12, retreat: 10, extraStep: 16, push: 20,
      shield: 30, freeze: 32, swap: 30, splitMove: 30,
      crown: 55, revive: 50,
    };
    let value = base[ability];
    if (ability === 'revive' && game.lost[color] === 0) value = 5; // nothing to bring back
    if (ability === 'crown') {
      let men = 0;
      game.forEachPiece(color, (p) => { if (!p.king) men++; });
      if (!men) value = 5; // every piece is already a king
    }
    return value;
  }

  // Picks one of the two offered abilities. With that tier full, it swaps out
  // its weakest one if the new one beats it, and otherwise turns the offer down.
  function chooseReward(game, color, level = 'normal') {
    const offer = game.pendingReward(color);
    if (!offer) return null;

    if (LEVELS[level] && LEVELS[level].random) {
      const ability = randomOf(offer.options);
      if (game.tierCount(color, offer.tier) < TIER_LIMITS[offer.tier]) return { ability };
      const held = ABILITY_IDS.filter((id) => ABILITIES[id].tier === offer.tier && game.inventory[color][id] > 0);
      // It might swap, it might not. It has no idea either way.
      if (!held.length || Math.random() < 0.3) return { ability: null };
      return { ability, replace: randomOf(held) };
    }
    const [best] = [...offer.options].sort((a, b) => wantValue(game, color, b) - wantValue(game, color, a));
    if (game.tierCount(color, offer.tier) < TIER_LIMITS[offer.tier]) return { ability: best };

    const held = ABILITY_IDS.filter((id) => ABILITIES[id].tier === offer.tier && game.inventory[color][id] > 0);
    const [weakest] = held.sort((a, b) => wantValue(game, color, a) - wantValue(game, color, b));
    if (weakest && wantValue(game, color, best) > wantValue(game, color, weakest)) {
      return { ability: best, replace: weakest };
    }
    return { ability: null }; // keep what it has
  }

  // ---------- Randy ----------

  // Randy doesn't weigh up a list of turns, he looks at the board. He picks a
  // square at random out of the ones where something could happen, then a
  // random thing to do from it — so a piece with one move is just as likely to
  // be chosen as a piece with six.
  function randomStart(game, useAbilities) {
    const bySquare = new Map();
    const add = (pos, option) => {
      const key = pos[0] * SIZE + pos[1];
      if (!bySquare.has(key)) bySquare.set(key, []);
      bySquare.get(key).push(option);
    };
    for (const move of game.legalMoves()) add(move.from, { move });
    if (useAbilities) {
      // An ability is aimed at a square too: one of his pieces, an enemy's,
      // or (for Revive) an empty one on his back row.
      for (const id of ABILITY_IDS) {
        for (const action of game.abilityActions(id)) add(action.select, { action });
      }
    }
    const keys = [...bySquare.keys()];
    if (!keys.length) return null;
    return randomOf(bySquare.get(randomOf(keys)));
  }

  // A whole turn, the Randy way: a random square, a random thing to do from
  // it, and then a random destination for every hop after that.
  function randomTurn(game, useAbilities) {
    const start = randomStart(game, useAbilities);
    if (!start) return { action: null, hops: [] };
    if (start.action) {
      const after = game.clone();
      after.useAbility(start.action);
      // A movement ability was his whole turn; after any other he still moves.
      const done = after.turn !== game.turn || after.over;
      return { action: start.action, hops: done ? [] : randomHops(after) };
    }
    return { action: null, hops: randomHops(game, start.move) };
  }

  function randomHops(game, first = null) {
    const g = game.clone();
    const hops = [];
    let move = first;
    if (!move) {
      const start = randomStart(g, false);
      if (!start) return hops;
      move = start.move;
    }
    for (;;) {
      hops.push(move);
      const result = g.move(move);
      if (!result || !result.continues) return hops;
      // Mid multi-jump the piece is forced on him, but whether he carries on
      // is another coin flip.
      if (Math.random() < 0.5) return hops;
      const next = randomStart(g, false);
      if (!next) return hops;
      move = next.move;
    }
  }

  // Returns the bot's turn as { action, hops }: an optional ability action to
  // use first, then the normal hops to play.
  function chooseTurn(game, level = 'normal') {
    const cfg = LEVELS[level] || LEVELS.normal;
    // No search, no scoring, no second thoughts.
    if (cfg.random) return randomTurn(game, cfg.abilities);

    let options = rootOptions(game, cfg.abilities);
    const pick = (o) => ({ action: o.action, hops: o.hops });
    if (options.length === 1 || Math.random() < (cfg.randomChance || 0)) {
      return pick(randomOf(options));
    }
    const tolerance = Math.random() < (cfg.slipChance || 0) ? cfg.slipTolerance : cfg.tolerance;

    // Iterative deepening: search 1 turn ahead, then 2, ... keeping the last
    // depth that finished before the time limit.
    deadline = cfg.timeLimit ? Date.now() + cfg.timeLimit : Infinity;
    let scored = null;
    for (let depth = 1; depth <= cfg.maxDepth; depth++) {
      try {
        scored = scoreOptions(game, options, depth, tolerance);
      } catch (e) {
        if (e !== TIMEOUT) throw e;
        break;
      }
      options = [...scored].sort((a, b) => b.score - a.score); // best first next time
      if (depth === 2 && options.length > ROOT_KEEP) {
        options = options.slice(0, ROOT_KEEP);
        scored = options;
      }
      if (Math.abs(options[0].score) >= WIN) break; // found a forced win or loss
    }
    deadline = Infinity;
    if (!scored) return pick(options[0]);

    const best = Math.max(...scored.map((o) => o.score));
    const good = scored.filter((o) => o.score >= best - tolerance);
    return pick(randomOf(good));
  }

  // ---------- Reviewing a finished game ----------

  // How likely a score is to end in a win for the side it's scored for,
  // from 0 to 1: even is a half, a piece up about two thirds, a forced win
  // certain. A slip is judged by how much of that it throws away, so giving
  // up a piece matters in a close game and hardly at all in one already won.
  function winChance(score) {
    if (score >= WIN / 2) return 1;
    if (score <= -WIN / 2) return 0;
    return 1 / (1 + Math.exp(-score / 200));
  }

  // How good a turn was: the best turn from `before`, against the turn
  // actually played (ending in `after`), searched the same way, as deep as
  // `timeLimit` allows. Returns null when there was only one choice.
  //   { best: { action, hops }, bestScore, playedScore, bestChance,
  //     playedChance, depth, bestCaptures, threatened }
  // threatened is whether the other side can jump something straight after.
  function reviewTurn(before, after, { timeLimit = 1200, maxDepth = 7 } = {}) {
    let options = rootOptions(before, true);
    if (options.length < 2) return null;
    let result = null;
    deadline = Date.now() + timeLimit;
    try {
      for (let depth = 1; depth <= maxDepth; depth++) {
        const scored = scoreOptions(before, options, depth, 0).sort((a, b) => b.score - a.score);
        const [best] = scored;
        const played = scoreFor(before, after, depth - 1, -Infinity, Infinity);
        result = {
          best: { action: best.action, hops: best.hops },
          bestScore: best.score,
          playedScore: Math.min(played, best.score),
          depth,
        };
        // As the bot does: after a shallow look, only the most promising
        // turns are searched deeper.
        options = depth >= 2 && scored.length > ROOT_KEEP ? scored.slice(0, ROOT_KEEP) : scored;
        if (Math.abs(best.score) >= WIN) break; // a forced win or loss either way
      }
      // A quick forced win was found. The turn played may win too, just more
      // slowly, so it gets a few more turns of looking ahead to show it.
      if (result && result.bestScore >= WIN && result.playedScore < WIN / 2) {
        for (let depth = result.depth + 1; depth <= result.depth + 4; depth++) {
          result.playedScore = Math.min(scoreFor(before, after, depth - 1, -Infinity, Infinity), result.bestScore);
          if (result.playedScore >= WIN / 2) break;
        }
      }
    } catch (e) {
      if (e !== TIMEOUT) throw e;
    } finally {
      deadline = Infinity;
    }
    if (!result) return null;
    result.bestChance = winChance(result.bestScore);
    result.playedChance = winChance(result.playedScore);
    result.bestCaptures = captureCount(result.best.hops);
    result.threatened = !after.over && after.turn !== before.turn
      && after.legalMoves().some((m) => m.capture);
    return result;
  }

  return { chooseTurn, chooseReward, reviewTurn, winChance, LEVELS, WIN };
})();

if (typeof module !== 'undefined') module.exports = { Bot };
