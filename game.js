// Chaos Checkers rules engine: American checkers (jumping optional) plus
// abilities earned by jumping. Pure game state and rules — no DOM.

// How many squares across the board is. Most boards are the usual eight,
// but a shape can ask for a bigger one, so this follows the game being
// played — every file reads it live rather than keeping a copy.
let SIZE = 8;
const RED = 'red';
const BLACK = 'black';

// Tier of the ability earned on each jump; repeats after the last entry.
const REWARD_TRACK = ['common', 'common', 'rare', 'rare', 'epic'];
// Most abilities of each tier a player can hold; rewards beyond that are lost.
const TIER_LIMITS = { common: 3, rare: 2, epic: 1 };
// Losing a piece fills your comeback meter by one; jumping a piece empties it
// by one. When it reaches this, you get the next reward on your track.
const COMEBACK_EVERY = 2;
// The game is a draw after this many turns in a row (40 each) without
// progress: no capture, no piece crowned, no Revive.
const DRAW_AFTER = 80;

// kind 'move': the ability is your move for the turn.
// kind 'pre': used before your move — you still move afterwards.
const ABILITIES = {
  sidestep: { tier: 'common', kind: 'move' },
  retreat: { tier: 'common', kind: 'move' },
  extraStep: { tier: 'common', kind: 'move' },
  push: { tier: 'common', kind: 'pre' },
  shield: { tier: 'rare', kind: 'pre' },
  freeze: { tier: 'rare', kind: 'pre' },
  swap: { tier: 'rare', kind: 'pre' },
  splitMove: { tier: 'rare', kind: 'pre' },
  crown: { tier: 'epic', kind: 'pre' },
  revive: { tier: 'epic', kind: 'pre' },
};
const ABILITY_IDS = Object.keys(ABILITIES);
const MOVE_ABILITIES = ABILITY_IDS.filter((id) => ABILITIES[id].kind === 'move');
const POOLS = {};
for (const id of ABILITY_IDS) (POOLS[ABILITIES[id].tier] ||= []).push(id);

// Boards that aren't the usual rectangle. Each shape says which squares are
// part of the board; the dark ones among those are the ones you play on. A
// shape has to look the same after a half turn, or one player would start
// with more pieces than the other.
// `fits` is given the square and how big the board is, so the same shape
// works at any size. `pieces` is how many each side starts with, filling
// from their own end. That number matters: crowd a small board and the
// first player simply runs out of squares and loses without a piece being
// taken. These come from playing each shape out.
// Each outline, given a square and how many squares across the board is.
const OUTLINES = {
  x: (r, c, n) => Math.abs(r - c) <= 1 || Math.abs(r + c - (n - 1)) <= 1,
  diamond: (r, c, n) => Math.abs(r - (n - 1) / 2) + Math.abs(c - (n - 1) / 2) <= n / 2 + 0.5,
  plus: (r, c, n) => (r >= n / 4 && r <= n - 1 - n / 4) || (c >= n / 4 && c <= n - 1 - n / 4),
  ellipse: (r, c, n) => Math.abs(c - (n - 1) / 2) <= (n - 1) / 2 - Math.abs(r - (n - 1) / 2) * 0.6,
};

// Classic is the ordinary game, and Classic Big the same at ten across. The
// outlines come in both sizes, since the board chooser asks for the size
// first and then lists what that size has.
const SHAPES = {
  full: { name: 'Classic', size: 8, pieces: 12, fits: () => true },
  x: { name: 'X', size: 8, pieces: 6, fits: OUTLINES.x },
  diamond: { name: 'Diamond', size: 8, pieces: 6, fits: OUTLINES.diamond },
  plus: { name: 'Plus', size: 8, pieces: 8, fits: OUTLINES.plus },
  ellipse: { name: 'Ellipse', size: 8, pieces: 5, fits: OUTLINES.ellipse },
  big: { name: 'Classic Big', size: 10, pieces: 20, fits: () => true },
  bigx: { name: 'X', size: 10, pieces: 6, fits: OUTLINES.x },
  bigdiamond: { name: 'Diamond', size: 10, pieces: 11, fits: OUTLINES.diamond },
  bigplus: { name: 'Plus', size: 10, pieces: 9, fits: OUTLINES.plus },
  bigellipse: { name: 'Ellipse', size: 10, pieces: 10, fits: OUTLINES.ellipse },
};
const SHAPE_IDS = Object.keys(SHAPES);

const shapeSize = (shape) => (SHAPES[shape] || SHAPES.full).size;

// Which squares exist, as a grid of true/false the size of that board.
const shapeMask = (shape) => {
  const { fits, size } = SHAPES[shape] || SHAPES.full;
  return Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) => !!fits(r, c, size)));
};

// Special tiles that turn up during a game (when tilesOn is set):
// - teleport: two linked pads; a piece that ends its move on one warps to
//   the other, if it's free.
// - trap: holds the piece that lands on it through its owner's next turn.
// - box: a mystery box, worth a power-up choice to whoever lands on it.
// A new tile glows for a turn (armed: false) before it does anything, so
// nobody walks onto one they couldn't see coming. Counted in turns, one
// player's each.
const TILE_KINDS = ['teleport', 'trap', 'box'];
const TILE_FIRST = 6; // turns before the first one
const TILE_EVERY = 6; // turns between new ones
const TILE_LIFE = 12; // turns a tile lasts once it's working
const TILE_MAX = 3; // on the board at once (a pair of pads counts as one)

const DIAGONALS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];

const inBounds = (r, c) => r >= 0 && r < SIZE && c >= 0 && c < SIZE;
const isDark = (r, c) => (r + c) % 2 === 1;
const opponent = (color) => (color === RED ? BLACK : RED);
const samePos = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
const forward = (color) => (color === RED ? -1 : 1);
const kingRow = (color) => (color === RED ? 0 : SIZE - 1);
const backRow = (color) => (color === RED ? SIZE - 1 : 0);
const emptyInventory = () => Object.fromEntries(ABILITY_IDS.map((id) => [id, 0]));

// Tier of the nth reward on a player's track (1-based).
const rewardTier = (step) => REWARD_TRACK[(step - 1) % REWARD_TRACK.length];

class CheckersGame {
  constructor() {
    this.rng = Math.random;
    this.reset();
  }

  reset(shape = 'full') {
    this.shape = SHAPES[shape] ? shape : 'full';
    SIZE = shapeSize(this.shape); // the board everything else measures against
    this.mask = shapeMask(this.shape);
    this.board = Array.from({ length: SIZE }, () => Array(SIZE).fill(null));
    // Every square you can play on, from black's end to red's. Each side
    // fills up from their own end, so the two armies mirror each other.
    const squares = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) if (isDark(r, c) && this.mask[r][c]) squares.push([r, c]);
    }
    const count = Math.min(SHAPES[this.shape].pieces, Math.floor(squares.length / 2));
    let id = 0;
    for (let i = 0; i < count; i++) {
      const [br, bc] = squares[i];
      const [rr, rc] = squares[squares.length - 1 - i];
      this.board[br][bc] = { id: id++, color: BLACK, king: false };
      this.board[rr][rc] = { id: id++, color: RED, king: false };
    }
    this.nextId = id;
    this.turn = RED;
    this.chainPiece = null; // [r, c] of the piece mid multi-jump, if any
    this.abilityUsed = false; // a 'pre' ability was used this turn
    this.winner = null;
    this.drawn = false;
    this.quietTurns = 0; // turns in a row without progress (see DRAW_AFTER)
    this.madeProgress = false; // progress happened during the current turn
    this.track = { [RED]: 0, [BLACK]: 0 }; // rewards taken from the track (jumps + comebacks)
    this.comeback = { [RED]: 0, [BLACK]: 0 }; // comeback meter (see COMEBACK_EVERY)
    this.lost = { [RED]: 0, [BLACK]: 0 }; // captured pieces that Revive can bring back
    this.inventory = { [RED]: emptyInventory(), [BLACK]: emptyInventory() };
    this.pending = { [RED]: [], [BLACK]: [] }; // reward choices waiting to be made
    this.tilesOn = false; // whether special tiles turn up (see TILE_KINDS)
    this.tiles = []; // { id, kind, at: [r, c], armed, life, link? }
    this.tileClock = 0; // turns played, for when the next tile turns up
    this.lastTile = null; // the last tile set off: { n, kind, color, at, to? }
  }

  clone() {
    SIZE = shapeSize(this.shape); // searches and tests hop between boards
    const g = Object.create(CheckersGame.prototype);
    g.rng = this.rng;
    g.shape = this.shape;
    g.mask = this.mask; // never changes during a game, so it can be shared
    g.board = this.board.map((row) => row.map((p) => p && { ...p }));
    g.nextId = this.nextId;
    g.turn = this.turn;
    g.chainPiece = this.chainPiece && [...this.chainPiece];
    g.abilityUsed = this.abilityUsed;
    g.winner = this.winner;
    g.drawn = this.drawn;
    g.quietTurns = this.quietTurns;
    g.madeProgress = this.madeProgress;
    g.track = { ...this.track };
    g.comeback = { ...this.comeback };
    g.lost = { ...this.lost };
    g.inventory = { [RED]: { ...this.inventory[RED] }, [BLACK]: { ...this.inventory[BLACK] } };
    g.pending = { [RED]: this.pending[RED].map((o) => ({ ...o })), [BLACK]: this.pending[BLACK].map((o) => ({ ...o })) };
    g.tilesOn = this.tilesOn;
    g.tiles = this.tiles.map((t) => ({ ...t, at: [...t.at] }));
    g.tileClock = this.tileClock;
    g.lastTile = this.lastTile;
    // A copy is for looking ahead (the bot, the review), and where a new tile
    // will turn up can't be known in advance: in a copy, none do.
    g.noNewTiles = true;
    return g;
  }

  // Everything that makes up a game, as plain data that can be sent to
  // another device and loaded with restore().
  snapshot() {
    return JSON.parse(JSON.stringify({
      shape: this.shape,
      board: this.board,
      nextId: this.nextId,
      turn: this.turn,
      chainPiece: this.chainPiece,
      abilityUsed: this.abilityUsed,
      winner: this.winner,
      drawn: this.drawn,
      quietTurns: this.quietTurns,
      madeProgress: this.madeProgress,
      track: this.track,
      comeback: this.comeback,
      lost: this.lost,
      inventory: this.inventory,
      pending: this.pending,
      tilesOn: this.tilesOn,
      tiles: this.tiles,
      tileClock: this.tileClock,
      lastTile: this.lastTile,
    }));
  }

  restore(state) {
    Object.assign(this, JSON.parse(JSON.stringify(state)));
    this.shape = SHAPES[this.shape] ? this.shape : 'full';
    SIZE = shapeSize(this.shape);
    this.mask = shapeMask(this.shape); // derived, so it isn't sent
    // A copy of the game from before there were tiles has none of these.
    if (!('tiles' in state)) Object.assign(this, { tilesOn: false, tiles: [], tileClock: 0, lastTile: null });
  }

  // The game has ended, with a winner or a draw.
  get over() {
    return !!this.winner || this.drawn;
  }

  forEachPiece(color, fn) {
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const piece = this.board[r][c];
        if (piece && piece.color === color) fn(piece, r, c);
      }
    }
  }

  // Is there a square there at all? Shapes other than Classic have gaps.
  onBoard(r, c) {
    return inBounds(r, c) && this.mask[r][c];
  }

  isEmpty(r, c) {
    return this.onBoard(r, c) && !this.board[r][c];
  }

  directions(piece) {
    if (piece.king) return DIAGONALS;
    const dr = forward(piece.color);
    return [[dr, -1], [dr, 1]];
  }

  // ---------- Normal moves ----------

  // All single-hop moves for the piece at (r, c), split into jumps and plain steps.
  // Frozen pieces can't move; shielded pieces can't be jumped.
  pieceMoves(r, c) {
    const piece = this.board[r][c];
    const jumps = [];
    const steps = [];
    if (!piece || piece.frozen) return { jumps, steps };

    for (const [dr, dc] of this.directions(piece)) {
      const r1 = r + dr;
      const c1 = c + dc;
      if (!this.onBoard(r1, c1)) continue;
      const neighbor = this.board[r1][c1];
      if (!neighbor) {
        steps.push({ from: [r, c], to: [r1, c1], capture: null });
        continue;
      }
      if (neighbor.color === piece.color || neighbor.shield) continue;
      if (this.isEmpty(r1 + dr, c1 + dc)) {
        jumps.push({ from: [r, c], to: [r1 + dr, c1 + dc], capture: [r1, c1] });
      }
    }
    return { jumps, steps };
  }

  // Legal moves for a color, ignoring any multi-jump in progress.
  // Captures are optional.
  movesFor(color) {
    const moves = [];
    this.forEachPiece(color, (piece, r, c) => {
      const m = this.pieceMoves(r, c);
      moves.push(...m.jumps, ...m.steps);
    });
    return moves;
  }

  // Legal moves for the side to move right now.
  legalMoves() {
    if (this.over) return [];
    if (this.chainPiece) {
      const [r, c] = this.chainPiece;
      return this.pieceMoves(r, c).jumps; // never interrupt a multi-jump
    }
    if (this.pendingReward(this.turn)) return []; // choose your reward first
    return this.movesFor(this.turn);
  }

  // Apply one hop. Returns a result describing what happened, or null if illegal.
  move({ from, to }) {
    const legal = this.legalMoves().find((m) => samePos(m.from, from) && samePos(m.to, to));
    if (!legal) return null;

    const [fr, fc] = legal.from;
    const [tr, tc] = legal.to;
    const piece = this.board[fr][fc];
    this.board[fr][fc] = null;
    this.board[tr][tc] = piece;

    let captured = null;
    let reward = null;
    let comeback = null;
    if (legal.capture) {
      this.madeProgress = true;
      const [cr, cc] = legal.capture;
      captured = this.board[cr][cc];
      this.board[cr][cc] = null;
      this.lost[captured.color]++;
      reward = this.advanceTrack(piece.color);
      this.comeback[piece.color] = Math.max(0, this.comeback[piece.color] - 1);
      if (++this.comeback[captured.color] >= COMEBACK_EVERY) {
        this.comeback[captured.color] = 0;
        comeback = this.advanceTrack(captured.color);
      }
    }

    let promoted = false;
    if (!piece.king && tr === kingRow(piece.color)) {
      piece.king = true;
      promoted = true;
      this.madeProgress = true;
    }

    // A capturing piece may keep jumping if it can (or stop via endTurn) —
    // unless it was just crowned, which ends the turn.
    const continues = !!captured && !promoted && this.pieceMoves(tr, tc).jumps.length > 0;
    let skipped = null;
    let tile = null;
    if (continues) {
      this.chainPiece = [tr, tc];
    } else {
      tile = this.landOn(tr, tc); // where the move ends
      if (tile && tile.promoted) promoted = true;
      skipped = this.passTurn();
    }

    return { move: legal, piece, captured, promoted, continues, reward, comeback, skipped, tile };
  }

  // Stop a multi-jump early and hand the turn over. Returns the color whose
  // turn was skipped, if any (see passTurn).
  endTurn() {
    if (!this.chainPiece) return null;
    this.landOn(...this.chainPiece); // the jumping stopped here
    return this.passTurn();
  }

  // How many abilities of `tier` a player is holding.
  tierCount(color, tier) {
    return POOLS[tier].reduce((n, id) => n + this.inventory[color][id], 0);
  }

  // Take the next reward on `color`'s track: two abilities of that tier to
  // pick between, waiting until it's their turn to choose.
  advanceTrack(color) {
    this.track[color]++;
    return this.offer(color, rewardTier(this.track[color]));
  }

  // Two different abilities of `tier` for `color` to pick between.
  offer(color, tier) {
    const pool = POOLS[tier];
    const first = Math.floor(this.rng() * pool.length);
    let second = Math.floor(this.rng() * (pool.length - 1));
    if (second >= first) second++; // a different one
    const offer = { color, tier, options: [pool[first], pool[second]] };
    this.pending[color].push(offer);
    return offer;
  }

  // The choice `color` has waiting, if any.
  pendingReward(color) {
    return this.pending[color][0] || null;
  }

  // Take one of the two offered abilities, or none of them. When that tier is
  // already full, `replace` says which held ability to give up for it.
  // Returns what happened, or null if the choice doesn't make sense.
  chooseReward(color, ability, replace = null) {
    const offer = this.pendingReward(color);
    if (!offer) return null;

    if (ability === null) { // turned it down
      this.pending[color].shift();
      return { color, tier: offer.tier, ability: null, replaced: null };
    }
    if (!offer.options.includes(ability)) return null;

    let replaced = null;
    if (this.tierCount(color, offer.tier) >= TIER_LIMITS[offer.tier]) {
      const holdsIt = replace && this.inventory[color][replace] > 0;
      if (!holdsIt || ABILITIES[replace].tier !== offer.tier) return null;
      this.inventory[color][replace]--;
      replaced = replace;
    }
    this.inventory[color][ability]++;
    this.pending[color].shift();
    return { color, tier: offer.tier, ability, replaced };
  }

  // Whether `color` can trade the abilities on offer for others: once per
  // offer, and only in a tier with more than the two already shown.
  canReroll(color) {
    const offer = this.pendingReward(color);
    return !!offer && !offer.rerolled && POOLS[offer.tier].length > 2;
  }

  // Swap the two abilities on offer for two others of the same tier, as
  // different from the old pair as the tier allows: Rare has four, so both
  // are new; Common has three, so one of them is. Returns the new offer.
  rerollReward(color) {
    if (!this.canReroll(color)) return null;
    const offer = this.pendingReward(color);
    const pool = POOLS[offer.tier];
    const pairs = [];
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) pairs.push([pool[i], pool[j]]);
    }
    const repeats = (pair) => pair.filter((id) => offer.options.includes(id)).length;
    const fewest = Math.min(...pairs.map(repeats));
    const fresh = pairs.filter((pair) => repeats(pair) === fewest);
    const options = fresh[Math.floor(this.rng() * fresh.length)];
    if (this.rng() < 0.5) options.reverse(); // either one can come first
    const rerolled = { ...offer, options, rerolled: true };
    this.pending[color][0] = rerolled;
    return rerolled;
  }

  // ---------- Abilities ----------

  // Every way the side to move can use `ability` right now. Each action has a
  // `select` square (clicked first) and, for two-click abilities, a `dest`.
  // Abilities can only be used at the start of a turn, one per turn.
  abilityActions(ability) {
    const color = this.turn;
    if (this.over || this.chainPiece || this.abilityUsed) return [];
    if (this.pendingReward(color)) return []; // choose your reward first
    if (!this.inventory[color][ability]) return [];
    return this.actionsFor(color, ability);
  }

  // Squares of the enemy pieces closest to (r, c) that Swap can trade with,
  // measured in king steps. Ties are all returned.
  nearestEnemies(r, c, color) {
    const enemy = opponent(color);
    let best = SIZE;
    let found = [];
    this.forEachPiece(enemy, (piece, er, ec) => {
      if (piece.shield) return; // shielded pieces can't be targeted
      if (!piece.king && r === kingRow(enemy)) return; // would land on its crowning row
      const distance = Math.max(Math.abs(er - r), Math.abs(ec - c));
      if (distance > best) return;
      if (distance < best) {
        best = distance;
        found = [];
      }
      found.push([er, ec]);
    });
    return found;
  }

  actionsFor(color, ability) {
    const out = [];
    const add = (select, dest = null) => out.push({ ability, select, dest });
    const enemy = opponent(color);

    if (ability === 'revive') {
      if (this.lost[color] > 0) {
        const r = backRow(color);
        for (let c = 0; c < SIZE; c++) if (isDark(r, c) && this.isEmpty(r, c)) add([r, c]);
      }
      return out;
    }

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const p = this.board[r][c];
        if (!p) continue;
        const own = p.color === color;

        switch (ability) {
          case 'sidestep':
            if (own && !p.frozen) {
              for (const dc of [-2, 2]) if (this.isEmpty(r, c + dc)) add([r, c], [r, c + dc]);
            }
            break;

          case 'retreat':
            if (own && !p.frozen && !p.king) {
              const dr = -forward(color);
              for (const dc of [-1, 1]) if (this.isEmpty(r + dr, c + dc)) add([r, c], [r + dr, c + dc]);
            }
            break;

          case 'extraStep':
            // Two steps in the piece's normal directions. Crowning stops a
            // piece, so a regular piece can't pass through its king row.
            if (own && !p.frozen) {
              const seen = new Set();
              for (const [dr1, dc1] of this.directions(p)) {
                const r1 = r + dr1;
                const c1 = c + dc1;
                if (!this.isEmpty(r1, c1)) continue;
                if (!p.king && r1 === kingRow(color)) continue;
                for (const [dr2, dc2] of this.directions(p)) {
                  const r2 = r1 + dr2;
                  const c2 = c1 + dc2;
                  const key = r2 * SIZE + c2;
                  if (!this.isEmpty(r2, c2) || seen.has(key)) continue;
                  seen.add(key);
                  add([r, c], [r2, c2]);
                }
              }
            }
            break;

          case 'shield':
            if (own && !p.shield) add([r, c]);
            break;

          case 'freeze':
            if (!own && !p.shield && !p.frozen) add([r, c]);
            break;

          case 'push':
            // Shove an enemy piece one square directly away from an adjacent
            // piece of yours. A regular piece can't be pushed onto the row
            // where it would be crowned.
            if (!own && !p.shield) {
              for (const [dr, dc] of DIAGONALS) {
                const pusher = this.onBoard(r - dr, c - dc) && this.board[r - dr][c - dc];
                if (!pusher || pusher.color !== color) continue;
                if (!this.isEmpty(r + dr, c + dc)) continue;
                if (!p.king && r + dr === kingRow(enemy)) continue;
                add([r, c], [r + dr, c + dc]);
              }
            }
            break;

          case 'swap':
            // Trade places with the nearest enemy piece in any direction,
            // in front or behind. If several are equally close, any of them
            // can be picked. A regular enemy piece can't be sent to the row
            // where it would be crowned.
            if (own && !p.frozen) {
              for (const [tr, tc] of this.nearestEnemies(r, c, color)) add([r, c], [tr, tc]);
            }
            break;

          case 'splitMove':
            // One plain step for any of your pieces before your normal move,
            // which can be the same piece again or a different one.
            if (own) for (const step of this.pieceMoves(r, c).steps) add([r, c], step.to);
            break;

          case 'crown':
            if (own && !p.king) add([r, c]);
            break;
        }
      }
    }
    return out;
  }

  // Apply an ability action. Returns a result, or null if illegal.
  useAbility({ ability, select, dest }) {
    const legal = this.abilityActions(ability).find(
      (a) => samePos(a.select, select) && (a.dest ? samePos(a.dest, dest) : !dest)
    );
    if (!legal) return null;

    const color = this.turn;
    this.inventory[color][ability]--;
    const [sr, sc] = legal.select;
    let piece = this.board[sr][sc];
    let promoted = false;
    const tiles = []; // special tiles set off by pieces moving

    switch (ability) {
      case 'sidestep':
      case 'retreat':
      case 'extraStep':
      case 'push':
      case 'splitMove': {
        const [dr, dc] = legal.dest;
        this.board[sr][sc] = null;
        this.board[dr][dc] = piece;
        const ownPiece = ability === 'extraStep' || ability === 'splitMove';
        if (ownPiece && !piece.king && dr === kingRow(color)) {
          piece.king = true;
          promoted = true;
          this.madeProgress = true;
        }
        tiles.push(this.landOn(dr, dc));
        break;
      }
      case 'swap': {
        const [dr, dc] = legal.dest;
        this.board[sr][sc] = this.board[dr][dc];
        this.board[dr][dc] = piece;
        if (!piece.king && dr === kingRow(color)) {
          piece.king = true;
          promoted = true;
          this.madeProgress = true;
        }
        tiles.push(this.landOn(dr, dc), this.landOn(sr, sc));
        break;
      }
      case 'shield':
        piece.shield = true;
        break;
      case 'freeze':
        piece.frozen = true;
        break;
      case 'crown':
        piece.king = true;
        this.madeProgress = true;
        break;
      case 'revive':
        piece = { id: this.nextId++, color, king: false };
        this.board[sr][sc] = piece;
        this.lost[color]--;
        this.madeProgress = true;
        tiles.push(this.landOn(sr, sc));
        break;
    }
    if (tiles.some((t) => t && t.promoted)) promoted = true;

    let skipped = null;
    if (ABILITIES[ability].kind === 'move') {
      skipped = this.passTurn();
    } else {
      this.abilityUsed = true;
      // Nothing left to move? Then the turn is over.
      if (this.movesFor(color).length === 0) skipped = this.passTurn();
    }
    return { action: legal, piece, promoted, skipped, tiles: tiles.filter(Boolean) };
  }

  // ---------- Special tiles ----------

  tileAt(r, c) {
    return this.tiles.find((t) => t.at[0] === r && t.at[1] === c) || null;
  }

  // A piece has just ended its move on (r, c). If a working tile is there,
  // it goes off. Returns what happened, or null:
  //   { kind, color, at, to?, promoted? }
  landOn(r, c) {
    const tile = this.tileAt(r, c);
    const piece = this.board[r][c];
    if (!tile || !tile.armed || !piece) return null;
    const event = { n: (this.lastTile ? this.lastTile.n : 0) + 1, kind: tile.kind, color: piece.color, at: [r, c] };

    if (tile.kind === 'teleport') {
      const other = this.tiles.find((t) => t.link === tile.link && t !== tile);
      if (!other || !this.isEmpty(...other.at)) return null; // someone's on the other pad
      const [tr, tc] = other.at;
      this.board[r][c] = null;
      this.board[tr][tc] = piece;
      event.to = [tr, tc];
      if (!piece.king && tr === kingRow(piece.color)) {
        piece.king = true;
        event.promoted = true;
        this.madeProgress = true;
      }
    } else if (tile.kind === 'trap') {
      // Through its owner's next turn: if it's their turn now, that's the
      // one after this.
      piece.stuck = piece.color === this.turn ? 2 : 1;
      piece.frozen = true;
      this.tiles = this.tiles.filter((t) => t !== tile); // a trap springs once
    } else if (tile.kind === 'box') {
      const roll = this.rng();
      this.offer(piece.color, roll < 0.6 ? 'common' : roll < 0.9 ? 'rare' : 'epic');
      this.tiles = this.tiles.filter((t) => t !== tile);
    }
    this.lastTile = event;
    return event;
  }

  // Once a turn: tiles that were glowing start working, old ones go, and
  // now and then a new one turns up.
  tickTiles() {
    if (!this.tilesOn) return;
    this.tileClock++;
    for (const tile of this.tiles) {
      if (!tile.armed) tile.armed = true;
      else tile.life--;
    }
    this.tiles = this.tiles.filter((t) => t.life > 0);
    // Pads go together: one without its partner is no use.
    this.tiles = this.tiles.filter((t) => t.kind !== 'teleport' || this.tiles.some((o) => o !== t && o.link === t.link));
    if (this.noNewTiles || this.over) return;
    const due = this.tileClock >= TILE_FIRST && (this.tileClock - TILE_FIRST) % TILE_EVERY === 0;
    const groups = new Set(this.tiles.map((t) => t.link ?? t.id)).size;
    if (due && groups < TILE_MAX) this.spawnTile();
  }

  // Puts a new tile, still glowing, on a random empty square (two, far
  // apart, for teleport pads).
  spawnTile(kind = TILE_KINDS[Math.floor(this.rng() * TILE_KINDS.length)]) {
    const free = [];
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        if (isDark(r, c) && this.isEmpty(r, c) && !this.tileAt(r, c)) free.push([r, c]);
      }
    }
    const pick = (list) => list[Math.floor(this.rng() * list.length)];
    const id = (this.tiles.reduce((n, t) => Math.max(n, t.id), 0)) + 1;
    const tile = (at, extra = {}) => ({ id: id + (extra.second ? 1 : 0), kind, at, armed: false, life: TILE_LIFE, ...extra });
    if (!free.length) return null;
    if (kind === 'teleport') {
      const a = pick(free);
      const far = free.filter(([r, c]) => Math.max(Math.abs(r - a[0]), Math.abs(c - a[1])) >= 3);
      if (!a || !far.length) return null;
      const b = pick(far);
      const made = [tile(a, { link: id }), tile(b, { link: id, second: true })];
      for (const t of made) delete t.second;
      this.tiles.push(...made);
      return made;
    }
    const made = tile(pick(free));
    this.tiles.push(made);
    return [made];
  }

  // ---------- Turns ----------

  // Can `color` do anything on their turn (a normal move or a movement ability)?
  canAct(color) {
    if (this.movesFor(color).length > 0) return true;
    return MOVE_ABILITIES.some(
      (id) => this.inventory[color][id] > 0 && this.actionsFor(color, id).length > 0
    );
  }

  // Hand the turn to the other player. Freezes wear off at the end of the
  // frozen player's turn; shields wear off when their owner's turn starts.
  // A player who can't act loses — unless it's only because of frozen pieces,
  // in which case they skip the turn. Returns the skipped color, if any.
  // Too many turns in a row without progress ends the game in a draw.
  passTurn() {
    this.quietTurns = this.madeProgress ? 0 : this.quietTurns + 1;
    this.madeProgress = false;
    this.chainPiece = null;
    this.abilityUsed = false;
    // A trapped piece stays stuck until its owner's turn after the trap.
    this.forEachPiece(this.turn, (p) => {
      if (p.stuck) {
        p.stuck--;
        p.frozen = p.stuck > 0;
      } else {
        p.frozen = false;
      }
    });
    this.turn = opponent(this.turn);
    this.tickTiles();
    this.forEachPiece(this.turn, (p) => { p.shield = false; });

    if (this.canAct(this.turn)) {
      if (this.quietTurns >= DRAW_AFTER) this.drawn = true;
      return null;
    }
    let frozen = false;
    this.forEachPiece(this.turn, (p) => { frozen ||= !!p.frozen || !!p.stuck; });
    if (!frozen) {
      this.winner = opponent(this.turn);
      return null;
    }
    const skipped = this.turn;
    this.passTurn();
    return skipped;
  }
}

if (typeof module !== 'undefined') {
  module.exports = {
    CheckersGame, RED, BLACK, ABILITIES, ABILITY_IDS, REWARD_TRACK,
    TIER_LIMITS, COMEBACK_EVERY, DRAW_AFTER, SHAPES, SHAPE_IDS, shapeMask,
    shapeSize, isDark, opponent, rewardTier, TILE_KINDS, TILE_FIRST, TILE_EVERY, TILE_LIFE, TILE_MAX,
  };
  // SIZE follows the board in play, so it's read fresh rather than copied.
  Object.defineProperty(module.exports, 'SIZE', { enumerable: true, get: () => SIZE });
}
