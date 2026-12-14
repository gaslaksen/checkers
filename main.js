// UI: main menu, board rendering, abilities, click handling, and driving the bot.

(() => {
  const BOT_COLOR = BLACK; // the human plays red (bottom, moves first)
  const BOT_DELAY = 500; // ms before the bot starts its turn
  const HOP_DELAY = 350; // ms between steps of a bot turn (ability, hops)

  const ABILITY_INFO = {
    sidestep: {
      name: 'Sidestep', icon: '↔️',
      help: 'Move a piece two squares sideways. This is your move.',
      pick: 'Pick a piece to move sideways.', dest: 'Pick where it goes.',
    },
    retreat: {
      name: 'Retreat', icon: '↩️',
      help: 'Move a regular piece one square diagonally backward. This is your move.',
      pick: 'Pick a piece to move backward.', dest: 'Pick where it goes.',
    },
    extraStep: {
      name: 'Extra Step', icon: '👣',
      help: 'Move a piece forward twice. This is your move.',
      pick: 'Pick a piece to move twice.', dest: 'Pick where it ends up.',
    },
    shield: {
      name: 'Shield', icon: '🛡️',
      help: "One of your pieces can't be captured or targeted until your next turn. Then make your move.",
      pick: 'Pick one of your pieces to shield.',
    },
    freeze: {
      name: 'Freeze', icon: '❄️',
      help: "An enemy piece can't move on its next turn. Then make your move.",
      pick: 'Pick an enemy piece to freeze.',
    },
    push: {
      name: 'Push', icon: '✋',
      help: 'Shove an enemy piece next to one of yours one square away. Then make your move.',
      pick: 'Pick an enemy piece next to one of yours.', dest: 'Pick where to push it.',
    },
    splitMove: {
      name: 'Split Move', icon: '➗',
      help: 'Move a piece one square, then make your move — with the same piece or a different one.',
      pick: 'Pick a piece to move one square.', dest: 'Pick where it goes.',
    },
    swap: {
      name: 'Swap', icon: '🔄',
      help: 'Swap one of your pieces with the nearest enemy piece, in front or behind. Then make your move.',
      pick: 'Pick one of your pieces to swap.', dest: 'Pick the nearest enemy piece to swap with.',
    },
    crown: {
      name: 'Crown', icon: '👑',
      help: 'Instantly make one of your pieces a king. Then make your move.',
      pick: 'Pick a piece to crown.',
    },
    revive: {
      name: 'Revive', icon: '✨',
      help: 'Bring back a captured piece on your back row. Then make your move.',
      pick: 'Pick an empty square on your back row.',
    },
  };
  const TIER_NAME = { common: 'Common', rare: 'Rare', epic: 'Epic' };

  // An ability's emoji inside a sentence, tagged like the others (icon-<id>)
  // so the CSS can adjust one that needs it.
  const iconTag = (id) => `<span class="icon-${id}">${ABILITY_INFO[id].icon}</span>`;

  // Inside the app: draw under the notch and home bar (the CSS keeps clear
  // of them), and drop the web page habits of zooming in. Pinch-zoom is
  // off in the app's settings too; this covers the page's side of it.
  if (IS_APP) {
    document.documentElement.classList.add('app');
    document.querySelector('meta[name="viewport"]').content +=
      ', viewport-fit=cover, maximum-scale=1, user-scalable=no';
  }

  const game = new CheckersGame();

  const menuEl = document.getElementById('menu');
  const menuDifficultyEl = document.getElementById('menu-difficulty');
  const menuPages = {
    main: document.getElementById('menu-main'),
    difficulty: document.getElementById('menu-difficulty'),
    size: document.getElementById('menu-size'),
    shape: document.getElementById('menu-shape'),
    glitch: document.getElementById('menu-glitch'),
    tooeasy: document.getElementById('menu-tooeasy'),
    settings: document.getElementById('menu-settings'),
    global: document.getElementById('menu-global'),
    search: document.getElementById('menu-search'),
    multiplayer: document.getElementById('menu-multiplayer'),
    online: document.getElementById('menu-online'),
    create: document.getElementById('menu-create'),
    join: document.getElementById('menu-join'),
  };
  const codeDisplayEl = document.getElementById('code-display');
  const codeInputEl = document.getElementById('code-input');
  // Not a game code. Typed into the join box, it opens something else.
  const SECRET_CODE = 'RNDY';
  const createStatusEl = document.getElementById('create-status');
  const joinStatusEl = document.getElementById('join-status');
  const gameEl = document.getElementById('game');
  const squaresEl = document.getElementById('squares');
  const piecesEl = document.getElementById('pieces');
  const statusEls = document.querySelectorAll('.status');
  const panelEls = { [RED]: document.getElementById('panel-red'), [BLACK]: document.getElementById('panel-black') };
  const resultEl = document.getElementById('result');
  const confirmEl = document.getElementById('confirm');

  const squareEls = [];
  const pieceEls = new Map(); // piece id -> element
  // A piece that's just been crowned glows until it next moves: piece id ->
  // the square it was crowned on. kingsSeen is every king so far this game.
  const newKings = new Map();
  const kingsSeen = new Set();
  let justCrowned = []; // squares where a piece became a king in this redraw
  // Every turn of this game, for the review afterwards (see Game review):
  // who moved, the game before and after, and what they did.
  let history = [];
  let turnRecord = null; // the turn being played, from its first step
  let review = null; // while a replay is on screen
  let mode = 'local'; // 'local' (two players, one device) | 'bot' | 'online'
  let botLevel = 'normal'; // 'easy' | 'normal' | 'hard'
  let myColor = RED; // online: the color this device plays
  let isHost = false; // online: the host owns the game state
  let onlineKind = 'friend'; // online: 'friend' (a code) or 'global' (a stranger), for the wording
  let netSession = 0; // bumped when leaving a connection so stale callbacks do nothing
  let pendingIntent = false; // online guest: waiting to hear back about a move
  let connectionLost = false; // online: the other player is gone
  let toastBuffer = null; // online host: messages to pass on to the guest
  let message = null; // the message showing in both panels right now
  let messageId = 0;
  const messageQueue = [];
  let soundBuffer = null; // online host: sounds to pass on to the guest
  let netAction = null; // online host: the ability used, so the guest can show it
  let netActor = null; // online host: whose action this was
  let flipped = false; // draw the board from black's side
  let boardShape = 'full'; // which board this game is played on
  let builtShape = null; // the shape the squares on screen were built for
  let shapesOn = false; // the board chooser, once you've found it
  let afterSize = null; // what picking a size leads to: the shapes, or a search
  let afterShape = null; // what to start once a board is chosen
  let session = 0; // bumped on new game / menu so stale bot timers do nothing
  let selected = null; // [r, c] of the piece picked for a normal move
  let activeAbility = null; // ability being aimed, if any
  let abilityPick = null; // [r, c] picked first, for two-click abilities
  let lastPath = []; // squares visited by the most recent move, for highlighting
  let zCounter = 1;
  let botMad = false; // the Too Easy Bot has stopped pretending
  let angerPending = false; // he's snapped, but you haven't been told yet
  let takenFromBot = 0; // his pieces you've captured
  let sinceCheat = 1; // his turns since the last one, so he never cheats twice over

  const CROWN_SVG =
    '<svg class="crown" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M3 18.5h18L19.6 8l-4.6 4.2L12 5l-3 7.2L4.4 8z"/></svg>';

  const isRandy = () => mode === 'bot' && botLevel === 'randy';
  const isTooEasy = () => mode === 'bot' && botLevel === 'tooeasy';
  // In the secret modes the bot brings its own colour and you play black.
  const BOT_SKIN = { randy: 'Purple', tooeasy: 'Yellow' };
  const label = (value) => {
    const skin = mode === 'bot' ? BOT_SKIN[botLevel] : null;
    if (skin && value === BLACK) return skin;
    if (skin && value === RED) return 'Black';
    return value[0].toUpperCase() + value.slice(1);
  };
  const isAt = (pos, r, c) => !!pos && pos[0] === r && pos[1] === c;
  const isBotTurn = () => mode === 'bot' && !game.over && game.turn === BOT_COLOR;
  const isGuest = () => mode === 'online' && !isHost;
  const tierOf = (ability) => ABILITIES[ability].tier;

  // Whose moves this device makes.
  function isHuman(color) {
    if (mode === 'bot') return color !== BOT_COLOR;
    if (mode === 'online') return color === myColor;
    return true; // both players share the device
  }

  // Can this device act right now?
  // Rewards wait while a multi-jump is in progress: you finish jumping, then
  // choose what each jump earned.
  const canAct = () => {
    if (review) return false; // a replay, just to watch
    if (game.over || !isHuman(game.turn) || pendingIntent || connectionLost) return false;
    if (game.chainPiece) return true;
    return !game.pendingReward(game.turn)
      && !(mode === 'local' && game.pendingReward(opponent(game.turn))); // the other player is still choosing
  };

  // ---------- Setup ----------

  // Black's side plays with the board turned around, so their pieces are
  // nearest to them. Squares keep their real coordinates either way.
  // The squares on screen have to match the board being played: the side
  // it's seen from online, and which squares exist at all.
  function syncBoardFrame() {
    const shouldFlip = mode === 'online' && myColor === BLACK;
    if (shouldFlip === flipped && builtShape === game.shape) return;
    flipped = shouldFlip;
    builtShape = game.shape;
    // Your panel goes below the board, next to your pieces, either way up.
    gameEl.classList.toggle('flipped-view', flipped);
    buildSquares();
  }

  function buildSquares() {
    gameEl.style.setProperty('--n', SIZE); // squares across, for the CSS grid
    squaresEl.innerHTML = '';
    squareEls.length = 0;
    for (let r = 0; r < SIZE; r++) squareEls.push([]);
    for (let i = 0; i < SIZE; i++) {
      for (let j = 0; j < SIZE; j++) {
        const r = flipped ? SIZE - 1 - i : i;
        const c = flipped ? SIZE - 1 - j : j;
        const sq = document.createElement('div');
        // Shapes other than Classic leave holes where there's no square.
        const kind = !game.mask[r][c] ? 'void' : isDark(r, c) ? 'dark' : 'light';
        sq.className = 'square ' + kind;
        sq.dataset.r = r;
        sq.dataset.c = c;
        squaresEl.appendChild(sq);
        squareEls[r][c] = sq;
      }
    }
  }
  buildSquares();

  squaresEl.addEventListener('click', (e) => {
    const sq = e.target.closest('.square');
    if (sq) onSquareClick(Number(sq.dataset.r), Number(sq.dataset.c));
  });

  for (const panel of Object.values(panelEls)) {
    panel.addEventListener('click', (e) => {
      const help = e.target.closest('.slot.help');
      if (help) {
        // Sharing one device, it opens facing whoever tapped it.
        if (!help.disabled) showGuide(mode === 'local' && panel === panelEls[BLACK]);
        return;
      }
      const btn = e.target.closest('.slot[data-ability]');
      if (btn && !btn.disabled) toggleAbility(btn.dataset.ability);
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!guideEl.hidden) guideEl.hidden = true;
    else if (!confirmEl.hidden) confirmEl.hidden = true;
    else if (activeAbility) toggleAbility(activeAbility);
  });

  // Closing the tab tells the other player right away, instead of leaving them
  // waiting for a move that isn't coming.
  window.addEventListener('pagehide', () => Net.sayGoodbye());

  // Coming back to the game after switching away: audio needs a nudge from a
  // real interaction, or the rest of the game plays silently.
  for (const event of ['pointerdown', 'keydown']) {
    document.addEventListener(event, () => Sound.resume(), { passive: true });
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) Sound.resume();
  });

  document.getElementById('play-bot').addEventListener('click', () => showMenuPage('difficulty'));
  document.getElementById('how-to-play').addEventListener('click', () => showGuide());
  document.getElementById('open-settings').addEventListener('click', showSettings);
  document.getElementById('play-tooeasy').addEventListener('click', () => {
    screenFlash('tint-gold');
    startGame('bot', 'tooeasy');
  });
  document.getElementById('play-randy').addEventListener('click', () => {
    screenFlash();
    startGame('bot', 'randy');
  });
  document.getElementById('share-code').addEventListener('click', shareCode);
  document.getElementById('open-multiplayer').addEventListener('click', () => showMenuPage('multiplayer'));
  document.getElementById('play-local').addEventListener('click', () => {
    if (!shapesOn) startGame('local');
    else chooseBoard('multiplayer', (shape) => startGame('local', null, shape));
  });
  document.getElementById('open-online').addEventListener('click', () => showMenuPage('online'));
  document.getElementById('create-game').addEventListener('click', () => {
    if (!shapesOn) {
      boardShape = 'full';
      createOnlineGame();
      return;
    }
    // Whoever makes the game picks the board; their friend gets it with the
    // first state the host sends.
    chooseBoard('online', (shape) => {
      boardShape = shape;
      createOnlineGame();
    });
  });
  document.getElementById('open-join').addEventListener('click', () => {
    showMenuPage('join');
    joinStatusEl.textContent = '';
    codeInputEl.value = '';
    codeInputEl.focus();
  });
  document.getElementById('join-game').addEventListener('click', joinOnlineGame);
  codeInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') joinOnlineGame();
  });
  for (const btn of document.querySelectorAll('[data-back]')) {
    btn.addEventListener('click', () => {
      leaveOnline();
      showMenuPage(btn.dataset.back);
    });
  }
  for (const btn of document.querySelectorAll('.to-menu')) btn.addEventListener('click', askLeaveGame);
  // Menu buttons and the like get a quiet tick.
  document.addEventListener('click', (e) => {
    if (e.target.closest('.menu-btn, .menu-back, .to-menu, .corner-btn, .choice, #join-game')) Sound.play('click');
  });
  document.getElementById('confirm-yes').addEventListener('click', () => {
    confirmEl.hidden = true;
    showMenu();
  });
  document.getElementById('confirm-no').addEventListener('click', () => {
    confirmEl.hidden = true;
  });
  document.getElementById('play-again').addEventListener('click', () => leaveFinishedGame(playAgain));
  document.getElementById('result-menu').addEventListener('click', () => leaveFinishedGame(showMenu));
  document.getElementById('view-board').addEventListener('click', hideResult);
  for (const btn of menuDifficultyEl.querySelectorAll('[data-level]')) {
    btn.addEventListener('click', () => {
      const level = btn.dataset.level;
      if (!shapesOn) startGame('bot', level);
      else chooseBoard('difficulty', (shape) => startGame('bot', level, shape));
    });
  }

  // ---------- The board chooser ----------

  // Tap the two checkers above the title while you're picking a difficulty
  // and the black one takes the red one — and the king's crown with it. Do
  // that and you get to choose what shape the board is.
  const tokensEl = document.getElementById('menu-tokens');

  // Every menu with a way to a board: the first one, the bot one, and the two
  // multiplayer ones (Same Device, and Create Game online). Global Play has
  // its own board choice, so it doesn't need them.
  const BOARD_MENUS = ['main', 'difficulty', 'multiplayer', 'online'];

  tokensEl.addEventListener('click', () => {
    if (BOARD_MENUS.every((page) => menuPages[page].hidden)) return;
    shapesOn = !shapesOn;
    knockTokens();
    // Every one of those lists turns upside down, too.
    menuEl.classList.toggle('shapes-on', shapesOn);
  });

  function knockTokens() {
    const black = tokensEl.querySelector('.token.black');
    const red = tokensEl.querySelector('.token.red');
    const hitter = shapesOn ? black : red;
    const hit = shapesOn ? red : black;
    const way = hitter === black ? 1 : -1;
    hitter.animate([
      { transform: 'translateX(0)' },
      { transform: `translateX(${way * 34}px)`, offset: 0.4 },
      { transform: 'translateX(0)' },
    ], { duration: 460, easing: 'ease-in-out' });
    hit.animate([
      { transform: 'translateX(0) rotate(0)' },
      { transform: `translateX(${way * 26}px) rotate(${way * 26}deg)`, offset: 0.55 },
      { transform: 'translateX(0) rotate(0)' },
    ], { duration: 520, easing: 'ease-out' });
    // The crown and the places change hands halfway through the knock.
    setTimeout(() => {
      Sound.play('capture');
      black.classList.toggle('king', shapesOn);
      red.classList.toggle('king', !shapesOn);
      tokensEl.classList.toggle('swapped', shapesOn);
    }, 190);
  }

  // Ask which board — the size, then the shape — and then do whatever was
  // waiting on the answer.
  function chooseBoard(backTo, start) {
    afterShape = start;
    chooseSize(backTo, showShapeMenu);
  }

  function chooseSize(backTo, next) {
    afterSize = next;
    menuPages.size.querySelector('[data-back]').dataset.back = backTo;
    showSizeMenu();
  }

  const BOARD_SIZES = [{ name: 'Normal', size: 8 }, { name: 'Big', size: 10 }];

  // A little picture of a board: its squares, with gaps where it has none.
  function boardPicture(n, mask = null) {
    const cells = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        cells.push(`<span class="${mask && !mask[r][c] ? 'off' : isDark(r, c) ? 'dark' : 'light'}"></span>`);
      }
    }
    return `<span class="shape-grid" style="--n: ${n}" aria-hidden="true">${cells.join('')}</span>`;
  }

  function showSizeMenu() {
    document.getElementById('size-list').innerHTML = BOARD_SIZES.map(({ name, size }) =>
      `<button type="button" class="shape-btn" data-size="${size}">${boardPicture(size)}
        <span class="shape-text"><b>${name}</b><small>${size}&times;${size}</small></span></button>`
    ).join('');
    showMenuPage('size');
  }

  // The shapes in that size. The ordinary 8x8 board isn't one of them — it's
  // the game you get whenever the checkers are left standing — but the big
  // one is, since there's no other way to play it.
  function showShapeMenu(size) {
    const ids = SHAPE_IDS.filter((id) => id !== 'full' && SHAPES[id].size === size);
    document.getElementById('shape-list').innerHTML = ids.map((id) =>
      `<button type="button" class="shape-btn" data-shape="${id}">${boardPicture(size, shapeMask(id))}
        <span class="shape-text"><b>${SHAPES[id].name}</b><small>${SHAPES[id].pieces} each</small></span></button>`
    ).join('');
    showMenuPage('shape');
  }

  document.getElementById('size-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-size]');
    if (btn && afterSize) afterSize(Number(btn.dataset.size));
  });

  document.getElementById('shape-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shape]');
    if (btn && afterShape) afterShape(btn.dataset.shape);
  });

  // ---------- Screens ----------

  // The display tearing for half a second. `tint` swaps the colours it tears
  // in — each secret door flashes in its own.
  function screenFlash(tint = null) {
    const flash = document.getElementById('screen-flash');
    flash.className = tint ? `screen-flash ${tint}` : 'screen-flash';
    flash.hidden = true;
    void flash.offsetWidth; // restart the animation
    flash.hidden = false;
    setTimeout(() => { flash.hidden = true; }, 640);
  }

  function showMenuPage(page) {
    for (const [name, el] of Object.entries(menuPages)) el.hidden = name !== page;
    // The gear is on every menu, except the one it opens. On that one, your
    // Game Center ID takes its place (see renderSettings).
    document.getElementById('open-settings').hidden = page === 'settings';
    if (page !== 'settings') document.getElementById('player-id').hidden = true;
    // While a search's two checkers circle, the pair above the title steps
    // aside so there aren't four on screen, and so do How to Play and
    // Settings.
    menuEl.classList.toggle('searching', page === 'search' && menuPages.search.classList.contains('searching'));
  }

  function startGame(newMode, level, shape = 'full') {
    if (settingsLoaded) giveDailyReroll();
    endReview();
    history = [];
    turnRecord = null;
    mode = newMode;
    if (level) botLevel = level;
    boardShape = shape; // an online guest gets the host's board on restore
    if (mode !== 'online') {
      myColor = RED;
      isHost = false;
    }
    session++;
    pendingIntent = false;
    game.reset(boardShape);
    // Special tiles: always in the other modes; in bot games, as Settings says.
    game.tilesOn = mode !== 'bot' || Store.get('tiles');
    lastTileSeen = 0;
    for (const el of tileEls.values()) el.remove();
    tileEls.clear();
    selected = null;
    activeAbility = null;
    abilityPick = null;
    lastPath = [];
    piecesEl.innerHTML = '';
    pieceEls.clear();
    kingsSeen.clear();
    newKings.clear();
    message = null;
    messageQueue.length = 0;
    hideResult();
    hideAnnounce();
    syncBoardFrame();
    for (const sq of squaresEl.children) sq.classList.remove('flash'); // see flash()
    // Two players on one device: the top half is turned around for the player
    // sitting opposite, and each side gets its own status bar and Menu button.
    gameEl.classList.toggle('hotseat', mode === 'local');
    gameEl.classList.toggle('solo-view', mode !== 'local');
    gameEl.classList.toggle('online', mode === 'online');
    gameEl.classList.toggle('vs-bot', mode === 'bot');
    document.body.classList.toggle('randy-mode', isRandy());
    document.body.classList.toggle('tooeasy-mode', isTooEasy());
    document.body.classList.remove('mad');
    botMad = false;
    angerPending = false;
    takenFromBot = 0;
    sinceCheat = 1;
    menuEl.hidden = true;
    gameEl.hidden = false;
    render();
  }

  function playAgain() {
    if (isGuest()) {
      Net.send({ type: 'intent', kind: 'restart' });
      return;
    }
    startGame(mode, null, boardShape); // same board again
    if (mode === 'online') Net.send({ type: 'start', state: game.snapshot() });
  }

  // Tapping Menu mid-game asks first, so a stray tap doesn't end the game.
  function askLeaveGame() {
    if (game.over) {
      leaveFinishedGame(showMenu);
      return;
    }
    if (connectionLost) {
      showMenu();
      return;
    }
    document.getElementById('confirm-sub').textContent = mode === 'online'
      ? `This game will end for you and ${theOther()}.`
      : 'This game will be lost.';
    confirmEl.hidden = false;
    document.getElementById('confirm-no').focus();
  }

  // Leaving a finished game is the one moment an ad may come between games
  // (the app decides whether one's due; the website never has any). Online,
  // the friend isn't kept waiting: Menu tells them first, and Play again
  // skips the ad entirely.
  let leaving = false;
  async function leaveFinishedGame(next) {
    if (leaving) return;
    leaving = true;
    try {
      if (mode !== 'online') {
        await Ads.betweenGames();
        next();
      } else if (next === showMenu) {
        next();
        await Ads.betweenGames();
      } else {
        next();
      }
    } finally {
      leaving = false;
    }
  }

  function showMenu() {
    endReview();
    session++;
    document.body.classList.remove('randy-mode', 'tooeasy-mode', 'mad');
    confirmEl.hidden = true;
    reactionsEl.hidden = true;
    hideReward();
    hideAnnounce();
    hideVersus();
    leaveOnline();
    hideResult();
    showMenuPage('main');
    gameEl.hidden = true;
    menuEl.hidden = false;
  }

  // ---------- Online play ----------

  function leaveOnline() {
    netSession++;
    onlineKind = 'friend';
    connectionLost = false;
    metFriend = false;
    theirPlayer = null;
    Net.sayGoodbye();
    Net.disconnect();
  }

  // Both players' Game Center accounts face to face as an online game starts.
  // Each device sends its own with its first message (the host's start, the
  // guest's hello), and the versus screen shows once: rematches skip it.
  // Without Game Center — everyone on the website — it's You and Friend (or
  // Opponent, in Global Play).
  let metFriend = false;
  let theirPlayer = null; // their Game Center { name, photo }, once it arrives

  const yourPlayer = () => GameCenter.player() || { name: 'You', photo: null };
  // Who's at the other end: "Friend · Black", "Your friend left the game."
  const otherName = () => (onlineKind === 'global' ? 'Opponent' : 'Friend');
  const theOther = () => `your ${otherName().toLowerCase()}`;
  const TheOther = () => theOther()[0].toUpperCase() + theOther().slice(1);
  // A panel's name in an online game: each player's Game Center name, or
  // without one You, Friend or Opponent. The colour dot beside it says who's
  // which colour.
  // Names come from other people's devices, so they're shown as text, never
  // as part of the page.
  const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  function onlineName(color) {
    const mine = color === myColor;
    const player = mine ? GameCenter.player() : theirPlayer;
    if (player) return escapeHtml(player.name);
    return mine ? 'You' : otherName();
  }

  function meetFriend(them) {
    metFriend = true;
    theirPlayer = trustedPlayer(them);
    showVersus(yourPlayer(), theirPlayer || { name: otherName(), photo: null }, game.shape);
    render(); // their name on their panel
  }

  // The host's versus screen is up before the guest's hello arrives; when it
  // does, their side fills in.
  function friendArrived(them) {
    const player = trustedPlayer(them);
    if (!player) return;
    theirPlayer = player;
    fillVersus('them', player);
    render();
  }

  // Handlers for one connection; `token` guards against a stale one.
  function netEvents(token, asHost) {
    return {
      open: () => {
        if (token !== netSession) return;
        if (!asHost) return; // the guest waits for the host's first state
        isHost = true;
        myColor = RED;
        startGame('online', null, boardShape); // the board you picked
        Net.send({ type: 'start', state: game.snapshot(), player: GameCenter.player() });
        meetFriend(null); // their name follows, in their hello
      },
      message: (msg) => {
        if (token === netSession) onNetMessage(msg, asHost);
      },
      closed: () => {
        if (token !== netSession) return;
        // In Global Play, someone who vanishes before the game starts is
        // nobody to miss: carry on looking.
        if (onlineKind === 'global' && gameEl.hidden && lastSearch) {
          startSearching(lastSearch.board, lastSearch.size);
          return;
        }
        onDisconnected();
      },
    };
  }

  async function createOnlineGame() {
    leaveOnline();
    const token = netSession;
    showMenuPage('create');
    codeDisplayEl.textContent = '····';
    setNote(createStatusEl, 'Getting a code…');
    try {
      const code = await Net.host(netEvents(token, true));
      if (token !== netSession) return;
      codeDisplayEl.textContent = code;
      setNote(createStatusEl, 'Waiting for your friend to join…');
    } catch (e) {
      if (token !== netSession) return;
      setNote(createStatusEl, "Couldn't reach the matchmaking service. Check your internet and try again.", true);
    }
  }

  async function joinOnlineGame() {
    const code = Net.normalizeCode(codeInputEl.value);
    if (code === SECRET_CODE) {
      // There is no game at the other end of this one.
      codeInputEl.value = '';
      setNote(joinStatusEl, '');
      screenFlash();
      Sound.play('glitch');
      showMenuPage('glitch');
      return;
    }
    if (code.length !== Net.CODE_LENGTH) {
      setNote(joinStatusEl, `A code is ${Net.CODE_LENGTH} letters and numbers.`, true);
      return;
    }
    leaveOnline();
    const token = netSession;
    setNote(joinStatusEl, 'Connecting…');
    try {
      await Net.join(code, netEvents(token, false));
      if (token !== netSession) return;
      isHost = false;
      myColor = BLACK;
      setNote(joinStatusEl, 'Connected — waiting for the game to start…');
    } catch (e) {
      if (token !== netSession) return;
      const message = e && e.message === 'no-game'
        ? "No game with that code. Check it and try again."
        : "Couldn't connect. Check your internet and try again.";
      setNote(joinStatusEl, message, true);
    }
  }

  // Hands the code and a link to whatever the phone or browser offers —
  // messages, mail, or just the clipboard.
  async function shareCode() {
    const code = codeDisplayEl.textContent.trim();
    if (!/^[A-Z0-9]+$/.test(code)) return;
    const url = location.href.split('?')[0].split('#')[0];
    const text = `Play Chaos Checkers with me — join with code ${code}: ${url}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Chaos Checkers', text, url });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNote(createStatusEl, 'Copied — paste it to your friend.');
    } catch (e) {
      if (e && e.name === 'AbortError') return; // they closed the share sheet
      setNote(createStatusEl, `Couldn't share automatically — your code is ${code}.`, true);
    }
  }

  function onNetMessage(msg, asHost) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'full') {
      setNote(joinStatusEl, 'That game already has two players.', true);
      leaveOnline();
      showMenuPage('online');
      return;
    }
    if (msg.type === 'react') {
      // Only the faces on the reaction buttons: anything else would let a
      // stranger write whatever they liked on your screen.
      if (ALL_REACTIONS.includes(msg.emoji)) showReaction(opponent(myColor), msg.emoji);
      return;
    }
    if (asHost) {
      if (msg.type === 'hello') friendArrived(msg.player);
      if (msg.type === 'intent') applyGuestIntent(msg);
      return;
    }
    // Guest: the host owns the game, so just show what it sends.
    if (msg.type === 'start') {
      mode = 'online';
      startGame('online');
      game.restore(msg.state);
      render();
      if (!metFriend) { // the first game on this connection, not a rematch
        Net.send({ type: 'hello', player: GameCenter.player() });
        meetFriend(msg.player);
      }
      return;
    }
    if (msg.type === 'state') {
      game.restore(msg.state);
      pendingIntent = false;
      activeAbility = null;
      abilityPick = null;
      lastPath = msg.path || lastPath;
      selected = game.chainPiece && isHuman(game.turn) ? game.chainPiece : null;
      render();
      if (msg.action) abilityEffect(msg.action);
      // Your own sounds already played here when you made the move.
      if (msg.by !== myColor) for (const name of msg.sounds || []) feedback(name);
      for (const event of msg.events || []) toast(event.text, event.tier);
      if (game.over) showResultSoon();
    }
  }

  // The host checks and applies whatever the guest asked to do.
  function applyGuestIntent(msg) {
    if (msg.kind === 'restart') {
      startGame('online');
      Net.send({ type: 'start', state: game.snapshot() });
      return;
    }
    if (game.over) return;
    // A reward is chosen whenever it's ready, which is usually just after
    // their turn has passed to us. The game itself checks one is waiting.
    if (msg.kind === 'reward') {
      startTurnEvents(opponent(myColor));
      applyReward(opponent(myColor), msg.ability, msg.replace || null);
      broadcast();
      return;
    }
    if (game.turn === myColor) return; // not their turn
    startTurnEvents(opponent(myColor));
    if (msg.kind === 'move') {
      const move = game.legalMoves().find((m) => isAt(m.from, ...msg.from) && isAt(m.to, ...msg.to));
      if (move) {
        const result = applyHop(move);
        render();
        if (!result.continues) afterTurn(result.skipped);
      }
    } else if (msg.kind === 'ability') {
      useAbility(msg.action);
    } else if (msg.kind === 'endTurn' && game.chainPiece) {
      const skipped = game.endTurn();
      render();
      afterTurn(skipped);
    }
    broadcast();
  }

  // Host: send the guest the new state, plus what to show and play.
  function broadcast() {
    if (mode !== 'online' || !isHost) return;
    Net.send({
      type: 'state',
      state: game.snapshot(),
      events: toastBuffer || [],
      sounds: soundBuffer || [],
      action: netAction,
      by: netActor,
      path: lastPath,
    });
    toastBuffer = null;
    soundBuffer = null;
    netAction = null;
  }

  function onDisconnected() {
    if (mode !== 'online' || connectionLost) return;
    const wasPlaying = !gameEl.hidden;
    netSession++;
    Net.disconnect();
    if (!wasPlaying) {
      setNote(createStatusEl, `${TheOther()} disconnected.`, true);
      return;
    }
    // Mid-game there's no way to carry on, so say so and offer the menu.
    connectionLost = true;
    render();
    showDisconnected();
  }

  function showDisconnected() {
    document.getElementById('result-tokens').innerHTML = '';
    document.getElementById('result-title').textContent = 'Disconnected';
    document.getElementById('result-sub').textContent =
      `${TheOther()} left the game or lost their connection.`;
    document.getElementById('play-again').hidden = true;
    resultEl.classList.add('lost');
    resultEl.hidden = false;
    document.getElementById('result-menu').focus();
  }

  function setNote(el, text, isError = false) {
    el.textContent = text;
    el.classList.toggle('error', isError);
  }

  // ---------- Input ----------

  function onSquareClick(r, c) {
    if (!canAct()) return;
    if (activeAbility) {
      onAbilityClick(r, c);
      return;
    }
    const moves = game.legalMoves();

    if (selected) {
      const move = moves.find((m) => isAt(m.from, ...selected) && isAt(m.to, r, c));
      if (move) {
        requestMove(move);
        return;
      }
    }

    // Mid multi-jump, clicking anywhere other than a jump target ends the turn.
    if (game.chainPiece) {
      requestEndTurn();
      return;
    }

    const canMove = moves.some((m) => isAt(m.from, r, c));
    selected = canMove && !isAt(selected, r, c) ? [r, c] : null;
    if (selected) Sound.play('select');
    render();
  }

  function toggleAbility(ability) {
    activeAbility = activeAbility === ability ? null : ability;
    abilityPick = null;
    selected = null;
    render();
  }

  function onAbilityClick(r, c) {
    const actions = game.abilityActions(activeAbility);
    if (abilityPick) {
      const action = actions.find((a) => isAt(a.select, ...abilityPick) && isAt(a.dest, r, c));
      if (action) {
        requestAbility(action);
        return;
      }
    }
    const picked = actions.filter((a) => isAt(a.select, r, c));
    if (picked.length && !picked[0].dest) {
      requestAbility(picked[0]);
      return;
    }
    abilityPick = picked.length && !isAt(abilityPick, r, c) ? [r, c] : null;
    render();
  }

  // ---------- Your moves ----------
  // Online, the guest asks the host to make the move and waits for the answer.
  // Everywhere else the move happens right here.

  function requestMove(move) {
    if (isGuest()) {
      Net.send({ type: 'intent', kind: 'move', from: move.from, to: move.to });
      const piece = game.board[move.from[0]][move.from[1]];
      feedback(move.capture ? 'capture' : 'move');
      if (piece && !piece.king && move.to[0] === (myColor === RED ? 0 : SIZE - 1)) feedback('crown');
      pendingIntent = true;
      render();
      return;
    }
    startTurnEvents();
    const result = applyHop(move);
    selected = result.continues ? move.to : null;
    render();
    if (!result.continues) afterTurn(result.skipped);
    broadcast();
  }

  function requestAbility(action) {
    if (isGuest()) {
      Net.send({ type: 'intent', kind: 'ability', action });
      Sound.play(soundFor(action.ability));
      pendingIntent = true;
      activeAbility = null;
      abilityPick = null;
      render();
      return;
    }
    startTurnEvents();
    useAbility(action);
    broadcast();
  }

  function requestEndTurn() {
    if (isGuest()) {
      Net.send({ type: 'intent', kind: 'endTurn' });
      pendingIntent = true;
      selected = null;
      render();
      return;
    }
    startTurnEvents();
    const skipped = game.endTurn();
    selected = null;
    render();
    afterTurn(skipped);
    broadcast();
  }

  // Host: start collecting what to pass on with the next state.
  function startTurnEvents(actor = myColor) {
    if (mode !== 'online' || !isHost) return;
    toastBuffer = [];
    soundBuffer = [];
    netAction = null;
    netActor = actor;
  }

  // ---------- Game actions (shared by the human and the bot) ----------

  function applyHop(move) {
    noteTurn().hops.push({ from: move.from, to: move.to, capture: move.capture || null });
    const mover = game.turn;
    const result = game.move(move);
    lastActor = mover;
    if (result.captured) turnCaptures++;
    if (result.captured && isTooEasy() && result.captured.color === BOT_COLOR) takenFromBot++;
    if (result.promoted) turnPromoted = true;
    sfx(result.captured ? 'capture' : 'move');
    if (result.promoted) sfx('crown');
    raise(result.piece);
    lastPath = lastPath.length && isAt(lastPath[lastPath.length - 1], ...move.from)
      ? [...lastPath, move.to]
      : [move.from, move.to];
    if (result.reward) rewardSound(result.reward);
    if (result.comeback) rewardSound(result.comeback);
    return result;
  }

  // A jump earns a choice, made at the start of that player's next turn.
  // Earning a reward just chimes. What it turned out to be gets its message
  // when it's chosen ("took …"), so it isn't said twice.
  function rewardSound({ tier }) {
    sfx(`reward${capitalize(tier)}`);
  }

  function useAbility(action) {
    noteTurn().action = action;
    const color = game.turn;
    const result = game.useAbility(action);
    sfx(soundFor(action.ability));
    if (result.promoted) sfx('crown');
    activeAbility = null;
    abilityPick = null;
    selected = null;
    raise(result.piece);
    if (action.dest) lastPath = [action.select, action.dest];
    flash(action.dest || action.select);
    render();
    abilityEffect(action);
    if (mode === 'online' && isHost) netAction = action; // so the guest can animate it too
    if (game.turn !== color || game.over) afterTurn(result.skipped);
    return result;
  }

  // Called whenever a turn ends.
  function afterTurn(skipped) {
    if (turnRecord) {
      history.push({ ...turnRecord, after: game.snapshot() });
      turnRecord = null;
    }
    botReactToTurn();
    checkAnger();
    turnCaptures = 0;
    turnPromoted = false;
    if (skipped) toast(`${label(skipped)} is frozen — turn skipped`, 'rare');
    const movesLeft = DRAW_AFTER - game.quietTurns;
    if (!game.over && (movesLeft === 20 || movesLeft === 10)) {
      toast(`No progress — draw in ${movesLeft} moves`, 'common');
    }
    if (game.over) {
      const botLost = mode === 'bot' && game.winner !== BOT_COLOR;
      if (mode === 'bot' && !game.drawn) botReact(botLost ? 'lost' : 'won', { always: true });
      showResultSoon(mode === 'bot' && !game.drawn ? 1600 : 700);
    }
    botTakesRewards();
    scheduleBot();
  }

  // Give the last move a moment to animate — and the bot a moment to react —
  // before covering the board.
  function showResultSoon(delay = 700) {
    const mySession = session;
    setTimeout(() => {
      if (mySession === session && game.over) showResult();
    }, delay);
  }

  function raise(piece) {
    const el = pieceEls.get(piece.id);
    if (el) el.style.zIndex = ++zCounter;
  }

  // ---------- Bot ----------

  function scheduleBot() {
    if (!isBotTurn()) return;
    if (game.pendingReward(opponent(BOT_COLOR))) return; // wait: you're still choosing
    const mySession = session;
    // Short wait so the player's move renders before the bot starts thinking;
    // time spent thinking counts toward BOT_DELAY.
    setTimeout(() => {
      if (mySession !== session) return;
      botTakesRewards(); // normally done already, at the end of the last turn
      if (game.over || !isBotTurn()) return;
      // Once he's angry, about half his turns aren't turns at all.
      if (botMad && sinceCheat > 0 && Math.random() < CHEAT_CHANCE && cheatTurn(mySession)) {
        sinceCheat = 0;
        return;
      }
      sinceCheat++;
      const started = Date.now();
      const { action, hops } = Bot.chooseTurn(game, botLevel);
      const steps = action ? [{ action }, ...hops] : hops;
      const wait = Math.max(0, BOT_DELAY - (Date.now() - started));
      setTimeout(() => {
        if (mySession === session) playBotSteps(steps, mySession);
      }, wait);
    }, 50);
  }

  // The bot picks its rewards as soon as it has them, the way a player
  // chooses straight after a jump, so they show up in its panel right away.
  // That includes comeback rewards it earns during your turn.
  function botTakesRewards() {
    if (mode !== 'bot' || game.over) return;
    while (game.pendingReward(BOT_COLOR)) {
      const choice = Bot.chooseReward(game, BOT_COLOR, botLevel);
      if (!applyReward(BOT_COLOR, choice.ability, choice.replace || null)) break;
    }
  }

  // Plays the bot's turn one step at a time so each part is visible.
  function playBotSteps(steps, mySession) {
    const [step, ...rest] = steps;
    if (step.action) {
      useAbility(step.action);
    } else {
      const result = applyHop(step);
      const done = !rest.length;
      const skipped = done && result.continues ? game.endTurn() : result.skipped; // bot chose to stop jumping
      render();
      if (done) afterTurn(skipped);
    }
    if (rest.length) {
      setTimeout(() => {
        if (mySession === session) playBotSteps(rest, mySession);
      }, HOP_DELAY);
    }
  }

  // ---------- The Too Easy Bot ----------

  // He is an Easy bot and nothing more, until you take enough off him. Then
  // he stops bothering with the rules. He can still be beaten: everything he
  // blows up fills your comeback meter, he never touches a shielded piece,
  // he never takes your last one, and he still thinks like an Easy bot.

  const MAD_AFTER = 4; // of his pieces, before he snaps
  const CHEAT_CHANCE = 0.55; // of his turns, once he has

  // How the end screen talks about whichever bot you were playing. The
  // secret two have names, so "the Tooeasy bot" won't do.
  function botResultLine(lost) {
    if (isTooEasy()) {
      if (lost) return botMad ? 'It cheated, and it still counts.' : 'The Too Easy Bot got you this time.';
      return botMad ? 'You beat the Too Easy Bot — cheating and all!' : 'You beat the Too Easy Bot!';
    }
    if (isRandy()) return lost ? 'Randy got you this time, and has no idea how.' : 'You beat Randy!';
    return lost ? `The ${label(botLevel)} Bot got you this time.` : `You beat the ${label(botLevel)} Bot!`;
  }

  const botName = () => {
    if (isTooEasy()) return botMad ? 'TOO EASY BOT' : 'Too Easy Bot';
    return `Bot · ${label(botLevel)}`;
  };

  function checkAnger() {
    if (!isTooEasy() || botMad || angerPending || game.over || takenFromBot < MAD_AFTER) return;
    angerPending = true;
    // The fourth piece is usually one you jumped, so you're busy claiming the
    // reward for it. Wait until that's out of the way — a message behind the
    // chooser is a message you never saw.
    const mySession = session;
    const reveal = (waited) => {
      if (mySession !== session || game.over) return;
      if (dialogOpen() && waited < 30000) {
        setTimeout(() => reveal(waited + 250), 250);
        return;
      }
      angerPending = false;
      botMad = true;
      document.body.classList.add('mad');
      screenFlash('tint-gold');
      sfx('glitch');
      announce('The Too Easy Bot is getting mad');
      render();
    };
    setTimeout(() => reveal(0), 400);
  }

  // One of his turns, spent cheating. Returns false if he can't think of
  // anything, in which case he plays a normal turn after all.
  function cheatTurn(mySession) {
    const cheats = [];
    if (explodeTarget()) cheats.push(cheatExplode);
    if (illegalMove()) cheats.push(cheatIllegal);
    if (borrowable().length) cheats.push(cheatBorrow);
    if (!cheats.length) return false;
    cheats[Math.floor(Math.random() * cheats.length)](mySession);
    return true;
  }

  // Which of your pieces he'd blow up. Not a shielded one, and never your
  // last — that would be a win, and he hasn't earned one.
  function explodeTarget() {
    const men = [];
    const kings = [];
    game.forEachPiece(RED, (p, r, c) => {
      if (!p.shield) (p.king ? kings : men).push([r, c]);
    });
    const targets = kings.length ? kings : men; // your best piece first
    const total = men.length + kings.length;
    if (!targets.length || total <= 1) return null;
    return targets[Math.floor(Math.random() * targets.length)];
  }

  function cheatExplode(mySession) {
    const at = explodeTarget();
    if (!at) return;
    const [r, c] = at;
    const el = pieceEls.get(game.board[r][c].id);
    toast('Too Easy Bot blew up your piece', 'epic');
    sfx('explode');
    flash(at);
    animate(el, [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: 'scale(1.7)', filter: 'brightness(3)', offset: 0.3 },
      { transform: 'scale(0.1)', filter: 'brightness(0.4)' },
    ], { duration: 420, easing: 'ease-out' });

    game.board[r][c] = null;
    game.lost[RED]++;
    game.madeProgress = true; // a piece left the board, so this isn't a stall
    // You still get the credit for losing it.
    if (++game.comeback[RED] >= COMEBACK_EVERY) {
      game.comeback[RED] = 0;
      rewardSound(game.advanceTrack(RED));
    }
    botReact('cheated', { always: true });
    // Let the blast finish before the board moves on.
    setTimeout(() => {
      if (mySession !== session) return;
      const skipped = game.passTurn();
      render();
      afterTurn(skipped);
    }, 420);
  }

  // Somewhere one of his pieces has no business going: sideways, backwards,
  // two squares at once. Dark squares only — he cheats, he isn't blind.
  function illegalMove() {
    const legal = new Set(game.movesFor(BOT_COLOR).map((m) => `${m.from}>${m.to}`));
    const options = [];
    game.forEachPiece(BOT_COLOR, (p, r, c) => {
      if (p.frozen) return;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const to = [r + dr, c + dc];
          if ((!dr && !dc) || !game.isEmpty(...to) || !isDark(...to)) continue;
          if (!p.king && to[0] === kingRow(BOT_COLOR)) continue; // no free crowns
          if (legal.has(`${[r, c]}>${to}`)) continue;
          options.push({ from: [r, c], to });
        }
      }
    });
    return options.length ? options[Math.floor(Math.random() * options.length)] : null;
  }

  function cheatIllegal() {
    const move = illegalMove();
    if (!move) return;
    const [fr, fc] = move.from;
    const [tr, tc] = move.to;
    toast('Too Easy Bot moved there. Somehow.', 'rare');
    sfx('glitch');
    game.board[tr][tc] = game.board[fr][fc];
    game.board[fr][fc] = null;
    lastPath = [move.from, move.to];
    flash(move.to);
    const skipped = game.passTurn();
    render();
    afterTurn(skipped);
  }

  // Powers he doesn't have. Granting one and letting the rules apply it keeps
  // the board honest even when he isn't.
  function borrowable() {
    const out = [];
    for (const id of ABILITY_IDS) {
      if (game.inventory[BOT_COLOR][id]) continue; // that one's really his
      game.inventory[BOT_COLOR][id] = 1;
      const actions = game.abilityActions(id);
      game.inventory[BOT_COLOR][id] = 0;
      if (actions.length) out.push(id);
    }
    return out;
  }

  function cheatBorrow(mySession) {
    const options = borrowable();
    if (!options.length) return;
    const ability = options[Math.floor(Math.random() * options.length)];
    game.inventory[BOT_COLOR][ability] = 1; // just for a moment
    const actions = game.abilityActions(ability);
    toast(`Too Easy Bot doesn't have ${ABILITY_INFO[ability].name}`, 'epic');
    sfx('glitch');
    useAbility(actions[Math.floor(Math.random() * actions.length)]);
    game.inventory[BOT_COLOR][ability] = 0; // in case the rules gave it back
    // That was only half a turn: he still gets to move.
    if (game.over || game.turn !== BOT_COLOR) return;
    setTimeout(() => {
      if (mySession !== session) return;
      const { hops } = Bot.chooseTurn(game, botLevel);
      if (hops.length) playBotSteps(hops, mySession);
    }, HOP_DELAY);
  }

  // ---------- Rendering ----------

  // Whether a king should still glow: yes from when it's crowned until it
  // leaves that square.
  function newKing(piece, r, c) {
    if (!piece.king) return false;
    const square = `${r},${c}`;
    if (!kingsSeen.has(piece.id)) {
      kingsSeen.add(piece.id);
      newKings.set(piece.id, square);
      justCrowned.push([r, c]);
    } else if (newKings.get(piece.id) !== square) {
      newKings.delete(piece.id);
    }
    return newKings.has(piece.id);
  }

  function render() {
    syncBoardFrame(); // an online guest can be sent a board of another shape
    const myTurn = canAct();
    const moves = myTurn && !activeAbility ? game.legalMoves() : [];
    const targets = selected ? moves.filter((m) => isAt(m.from, ...selected)) : [];
    const abilityActions = myTurn && activeAbility ? game.abilityActions(activeAbility) : [];
    const pickable = abilityPick ? [] : abilityActions.map((a) => a.select);
    const abilityTargets = abilityPick
      ? abilityActions.filter((a) => isAt(a.select, ...abilityPick)).map((a) => a.dest)
      : [];
    const lifted = selected || abilityPick;

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const sq = squareEls[r][c];
        const isTarget = targets.some((m) => isAt(m.to, r, c)) || abilityTargets.some((p) => isAt(p, r, c));
        // A target with a piece on it (Swap) gets a ring, since a dot would be hidden.
        const isPickable = pickable.some((p) => isAt(p, r, c)) || (isTarget && !!game.board[r][c]);
        sq.classList.toggle('selected', isAt(lifted, r, c));
        sq.classList.toggle('target', isTarget);
        sq.classList.toggle('pickable', isPickable);
        sq.classList.toggle('last-move', lastPath.some((p) => isAt(p, r, c)));
        sq.classList.toggle('clickable', isTarget || isPickable || moves.some((m) => isAt(m.from, r, c)));
      }
    }

    const seen = new Set();
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const piece = game.board[r][c];
        if (!piece) continue;
        seen.add(piece.id);

        let el = pieceEls.get(piece.id);
        if (!el) {
          el = document.createElement('div');
          el.className = 'piece ' + piece.color;
          el.innerHTML = '<div class="disc">' + CROWN_SVG + '</div>';
          piecesEl.appendChild(el);
          pieceEls.set(piece.id, el);
        }
        const [dr, dc] = flipped ? [SIZE - 1 - r, SIZE - 1 - c] : [r, c];
        el.style.transform = `translate(${dc * 100}%, ${dr * 100}%)`;
        el.classList.toggle('king', piece.king);
        el.classList.toggle('new-king', newKing(piece, r, c));
        el.classList.toggle('selected', isAt(lifted, r, c));
        el.classList.toggle('shielded', !!piece.shield);
        el.classList.toggle('frozen', !!piece.frozen && !piece.stuck);
        el.classList.toggle('trapped', !!piece.stuck);
      }
    }

    // Fade out captured pieces, then remove them.
    for (const [id, el] of pieceEls) {
      if (seen.has(id)) continue;
      pieceEls.delete(id);
      el.classList.add('captured');
      setTimeout(() => el.remove(), 300);
    }

    renderTiles();
    renderStatus();
    maybeShowReward();
    renderPanel(RED);
    renderPanel(BLACK);
    celebrateCrownings();
    tileEvent();
  }

  // ---------- Special tiles ----------

  // Teleport pads, traps and mystery boxes, drawn under the pieces (see
  // landOn in game.js for what each does). A new one glows for a turn
  // before it works.
  const tilesEl = document.getElementById('tiles');
  const tileEls = new Map(); // tile id -> element
  const TILE_ICONS = { teleport: '', trap: '🪤', box: '🎁' };

  function renderTiles() {
    const seen = new Set();
    for (const tile of game.tiles || []) {
      seen.add(tile.id);
      let el = tileEls.get(tile.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `tile tile-${tile.kind}`;
        el.innerHTML = `<span class="tile-icon">${TILE_ICONS[tile.kind]}</span>`;
        tilesEl.appendChild(el);
        tileEls.set(tile.id, el);
      }
      el.style.transform = transformFor(tile.at);
      el.classList.toggle('warming', !tile.armed);
      el.classList.toggle('pair-b', tile.kind === 'teleport' && tile.link % 2 === 0);
      el.classList.toggle('fading', tile.armed && tile.life <= 2); // about to go
    }
    for (const [id, el] of tileEls) {
      if (seen.has(id)) continue;
      tileEls.delete(id);
      el.classList.add('gone');
      setTimeout(() => el.remove(), 400);
    }
  }

  // A tile was just set off (on this device or the other one, or in a
  // replay): its effect, a sound, and a word about it. Played once each, in
  // the order they happen.
  let lastTileSeen = 0;
  function tileEvent() {
    const event = game.lastTile;
    const n = event ? event.n : 0;
    if (n <= lastTileSeen) {
      lastTileSeen = n; // a replay going back
      return;
    }
    lastTileSeen = n;
    const who = label(event.color);
    const say = (text, tier) => { // just here: the other device says its own
      const buffer = toastBuffer;
      toastBuffer = null;
      toast(text, tier);
      toastBuffer = buffer;
    };
    if (event.kind === 'teleport') {
      Sound.play('abilitySwap');
      say(`🌀 ${who} teleported!`, 'rare');
      teleport(elementAt(event.to), event.at, event.to);
      if (!effectsOff()) {
        fx(event.at, 'portal', 900, 'rare');
        fx(event.to, 'portal', 900, 'rare');
        beam(event.at, event.to);
      }
    } else if (event.kind === 'trap') {
      Sound.play('abilityFreeze');
      say(`🪤 ${who} stepped in a trap: stuck for a turn`, 'common');
      animate(elementAt(event.at), [
        { transform: 'scale(1)' },
        { transform: 'scale(0.82, 0.9)', offset: 0.3 },
        { transform: 'scale(1)' },
      ], { duration: 360, easing: 'ease-out' });
      if (!effectsOff()) {
        fx(event.at, 'wave', 800, 'trap');
        shake(2);
      }
    } else if (event.kind === 'box') {
      Sound.play('rewardRare');
      say(`🎁 ${who} opened a mystery box!`, 'epic');
      if (!effectsOff()) {
        fx(event.at, 'flare', 900, 'gold');
        burst(event.at, { count: 16, kind: 'star', look: 'gold', size: 40, spread: 1.1 });
      }
    }
    if (event.promoted) celebrateCrownings();
  }

  // Reaching the far row gets the same light show as the Crown power-up, a
  // moment later, once the piece has slid there. The power-up plays its own
  // straight after this redraw, so a king it made is skipped here.
  function celebrateCrownings() {
    if (!justCrowned.length) return;
    const squares = justCrowned;
    justCrowned = [];
    const mine = session;
    setTimeout(() => {
      if (mine !== session) return;
      for (const square of squares) {
        if (crownedByPowerUp === `${square}`) continue;
        crownBurst(square);
        animate(elementAt(square), [
          { transform: 'scale(1)', filter: 'brightness(1)' },
          { transform: 'scale(1.3)', filter: 'brightness(2)', offset: 0.35 },
          { transform: 'scale(1)', filter: 'brightness(1)' },
        ], { duration: 520, easing: 'ease-out' });
      }
      crownedByPowerUp = null;
    }, 180);
  }

  // A game that's finished, or one the other player has left, is just there
  // to look at: nobody's turn, and nothing to tap.
  const stopped = () => game.over || connectionLost;

  function renderStatus() {
    const color = game.drawn ? 'draw' : game.winner || game.turn;
    let text = `${label(game.turn)} to move`;
    if (game.winner) text = `${label(game.winner)} wins!`;
    else if (game.drawn) text = 'Draw!';
    else if (connectionLost) text = 'Disconnected';
    const swatch = connectionLost && !game.over ? '' : `<span class="swatch ${color}"></span>`;
    const html = `${swatch}<span>${text}</span>`;
    for (const el of statusEls) el.innerHTML = html;
    for (const btn of document.querySelectorAll('.react-toggle')) btn.disabled = stopped();
    if (stopped()) reactionsEl.hidden = true;
  }

  function renderPanel(color) {
    const panel = panelEls[color];
    const myTurn = !stopped() && game.turn === color;
    const controllable = myTurn && isHuman(color);
    panel.classList.toggle('active', myTurn);
    // Only the power-ups of whoever's playing on this device glow: not the
    // bot's, and not the other player's online.
    panel.classList.toggle('glows', isHuman(color));

    let name = label(color);
    if (mode === 'bot') name = isHuman(color) ? 'You' : botName();
    else if (mode === 'online') name = onlineName(color);

    // Reward track: one pip per step in the current cycle.
    const step = game.track[color];
    const done = step % REWARD_TRACK.length;
    const nextTier = rewardTier(step + 1);
    const nextFull = game.tierCount(color, nextTier) >= TIER_LIMITS[nextTier];
    const pips = REWARD_TRACK.map(
      (tier, i) => `<span class="pip tier-${tier}${i < done ? ' filled' : ''}"></span>`
    ).join('');

    // One slot per ability you can hold: three Common, two Rare, one Epic.
    // Empty slots stay visible, so the row is always the same size and the
    // limits are obvious without reading anything.
    const slots = [];
    for (const tier of ['common', 'rare', 'epic']) {
      const mine = ABILITY_IDS.filter((id) => tierOf(id) === tier)
        .flatMap((id) => Array(game.inventory[color][id]).fill(id));
      for (let i = 0; i < TIER_LIMITS[tier]; i++) slots.push({ tier, ability: mine[i] || null });
    }

    // How far into their glow the buttons already are (see .slot in
    // style.css): the same clock for every redraw, so it never restarts.
    const phase = -Math.round(performance.now() % 252000);
    const buttons = slots.map(({ tier, ability }) => {
      if (!ability) {
        return `<span class="slot empty tier-${tier}" title="Empty ${TIER_NAME[tier]} slot"></span>`;
      }
      const info = ABILITY_INFO[ability];
      const usable = controllable && game.abilityActions(ability).length > 0;
      return `<button type="button" class="slot tier-${tier}${activeAbility === ability ? ' active' : ''}"
        data-ability="${ability}" title="${info.name}: ${info.help}" ${usable ? '' : 'disabled'}
        style="--phase: ${phase}ms">
        <span class="slot-icon icon-${ability}" aria-hidden="true">${info.icon}</span>
        <span class="slot-name">${info.name}</span></button>`;
    });

    let hint = '';
    if (controllable && activeAbility) {
      const info = ABILITY_INFO[activeAbility];
      // Short enough for one line — the guide explains what each ability does.
      hint = `${info.name}: ${abilityPick ? info.dest : info.pick}`;
    } else if (controllable && game.abilityUsed) {
      hint = 'Now make your move.';
    }

    // One reserved line per panel, so the board never shifts: the hint while
    // aiming an ability, otherwise whatever just happened. Messages go in the
    // top panel only — except for two players on one device, where each
    // panel gets a copy so both can read it the right way up.
    const showsMessages = mode === 'local' || color === (flipped ? RED : BLACK); // the top panel
    const line = hint
      ? `<span class="panel-hint">${hint}</span>`
      : message && showsMessages
        ? `<span class="panel-message tier-${message.tier}" data-msg="${message.id}">${message.text}</span>`
        : '';

    // The ? only on the panels of players on this device: not the bot's,
    // and not the other player's online. Their boxes stay the same size as
    // yours, centred in the space (see .no-help in style.css).
    const comeback = game.comeback[color];
    const trackHelp =
      'Every jump earns an ability: ' +
      REWARD_TRACK.map((t) => TIER_NAME[t]).join(', ') + ', then it repeats. ' +
      `You can hold ${TIER_LIMITS.common} Common, ${TIER_LIMITS.rare} Rare and ${TIER_LIMITS.epic} Epic.`;
    const comebackHelp =
      'Goes up when you lose a piece and down when you jump one. ' +
      `At ${COMEBACK_EVERY}, you get the next reward on your track.`;

    panel.innerHTML = `
      <div class="panel-head">
        <span class="swatch ${color}"></span><span class="panel-name">${name}</span>
        <span class="comeback" title="${comebackHelp}">Comeback ${comeback}/${COMEBACK_EVERY}</span>
        <div class="track" title="${trackHelp}">
          ${pips}<span class="track-next">Next: <span class="tier-${nextTier}">${TIER_NAME[nextTier]}</span>${nextFull ? ' (full)' : ''}</span>
        </div>
      </div>
      <div class="abilities${isHuman(color) ? '' : ' no-help'}">${buttons.join('')}
        ${!isHuman(color) ? '' : `<button type="button" class="slot help" title="What do these do?" aria-label="Ability guide" ${stopped() ? 'disabled' : ''}>?</button>`}
      </div>
      <div class="panel-line">${line}</div>`;
  }

  // ---------- End-of-game screen ----------

  function showResult({ again = false } = {}) {
    const { winner } = game;
    let title;
    let sub;
    let lost = false;
    if (game.drawn) {
      title = 'Draw!';
      sub = '40 moves each without a capture or new king.';
    } else if (mode === 'bot') {
      lost = winner === BOT_COLOR;
      title = lost ? 'Bot wins!' : 'You win!';
      sub = botResultLine(lost);
    } else if (mode === 'online') {
      lost = winner !== myColor;
      title = lost ? `${theirPlayer ? theirPlayer.name : otherName()} wins!` : 'You win!';
      sub = lost ? 'Better luck in the rematch.' : 'Nicely played.';
    } else {
      const loser = opponent(winner);
      let piecesLeft = 0;
      game.forEachPiece(loser, () => piecesLeft++);
      title = `${label(winner)} wins!`;
      sub = piecesLeft ? `${label(loser)} has no moves left.` : `Every ${label(loser)} piece was captured.`;
    }

    recordGame(lost);

    const colors = game.drawn ? [RED, BLACK] : [winner];
    document.getElementById('result-tokens').innerHTML = colors
      .map((c) => `<div class="token ${c} king"><div class="disc">${CROWN_SVG}</div></div>`)
      .join('');
    document.getElementById('result-title').textContent = title;
    document.getElementById('result-sub').textContent = sub;
    document.getElementById('play-again').hidden = false;
    resultEl.classList.toggle('lost', lost);
    showReviewOffer();
    resultEl.hidden = false;
    document.getElementById('play-again').focus();
    if (again) return; // back from a replay: no second fanfare
    Sound.play(game.drawn ? 'draw' : lost ? 'lose' : 'win');
    if (!lost && !game.drawn) launchConfetti();
  }

  // Each finished game counts once, however many times its result is shown.
  let recordedSession = null;
  function recordGame(lost) {
    if (recordedSession === session) return;
    recordedSession = session;
    Store.countGame();
    if (mode === 'bot') Store.recordBotGame(botLevel, game.drawn ? 'draw' : lost ? 'loss' : 'win');
  }

  function hideResult() {
    resultEl.hidden = true;
    document.getElementById('confetti').innerHTML = '';
  }

  function launchConfetti() {
    const colors = ['#f4cf5e', '#cf3a2e', '#5aa9ff', '#c084fc', '#ebe7df'];
    const el = document.getElementById('confetti');
    el.innerHTML = '';
    for (let i = 0; i < 90; i++) {
      const bit = document.createElement('span');
      bit.style.left = `${Math.random() * 100}%`;
      bit.style.background = colors[i % colors.length];
      bit.style.animationDuration = `${2.5 + Math.random() * 2.5}s`;
      bit.style.animationDelay = `${Math.random() * 1.5}s`;
      el.appendChild(bit);
    }
  }

  // ---------- Global play ----------

  // Playing someone you don't know. Pick a board, and findMatch (net.js)
  // looks for someone else who picked the same one; then it's an online game
  // like one with a friend. Whoever ends up hosting plays on the board they
  // picked, so a random one stays a surprise for both until it starts.
  const globalStatusEl = document.getElementById('global-status');
  const cancelSearchBtn = document.getElementById('cancel-search');
  const searchBotBtn = document.getElementById('search-bot');
  const QUIET_MS = 30000; // nobody yet: offer the bot
  const GIVE_UP_MS = 5 * 60000; // nobody at all: stop looking
  // The full board at each size. Random never picks one: that's Classic.
  const CLASSIC = { 8: 'full', 10: 'big' };
  let searching = null; // { token, timers } while looking
  let lastSearch = null; // { board, size }: the last thing looked for
  let searchPaused = false; // stopped because the app went to the background

  const randomShape = (size) => {
    const ids = SHAPE_IDS.filter((id) => SHAPES[id].size === size && id !== CLASSIC[size]);
    return ids[Math.floor(Math.random() * ids.length)];
  };
  const shapeFor = ({ board, size }) => (board === 'classic' ? CLASSIC[size] : randomShape(size));

  function startSearching(board, size) {
    stopSearching();
    leaveOnline();
    const token = netSession;
    lastSearch = { board, size };
    searchPaused = false;
    const shape = shapeFor(lastSearch);
    searching = { token, timers: [] };
    document.getElementById('search-board').textContent =
      `${board === 'classic' ? 'Classic' : 'Random shape'} · ${size}×${size}`;
    cancelSearchBtn.textContent = 'Cancel';
    searchBotBtn.hidden = true;
    menuPages.search.classList.add('searching'); // the circling checkers
    setNote(globalStatusEl, 'Looking for a player');
    showMenuPage('search');

    const after = (ms, fn) => searching.timers.push(setTimeout(() => {
      if (searching && searching.token === token) fn();
    }, ms));
    after(QUIET_MS, () => {
      setNote(globalStatusEl, "No one else is looking right now. Keep waiting, or play the bot.");
      searchBotBtn.hidden = false;
    });
    after(GIVE_UP_MS, () => endSearch('No one turned up. Try again in a little while.'));

    Net.findMatch(`${board}-${size}`, (asHost) => {
      // Found someone. Everything's set before their first message arrives.
      stopSearching();
      setNote(globalStatusEl, 'Found a player!');
      onlineKind = 'global';
      isHost = asHost;
      myColor = asHost ? RED : BLACK;
      if (asHost) boardShape = shape;
      return netEvents(token, asHost);
    }).catch(() => {
      if (token !== netSession) return;
      endSearch("Couldn't reach the matchmaking service. Check your internet and try again.", true);
    });
  }

  // Stops the search's clock and the circling checkers, not the connection.
  function stopSearching() {
    if (!searching) return;
    searching.timers.forEach(clearTimeout);
    searching = null;
    menuPages.search.classList.remove('searching');
    menuEl.classList.remove('searching');
  }

  function endSearch(text, isError = false) {
    stopSearching();
    leaveOnline();
    setNote(globalStatusEl, text, isError);
    cancelSearchBtn.textContent = 'Back';
    searchBotBtn.hidden = false;
  }

  cancelSearchBtn.addEventListener('click', () => {
    stopSearching();
    leaveOnline();
    searchPaused = false;
    showMenuPage('global');
  });

  // The bot, on the board you were looking for, while nobody's around.
  searchBotBtn.addEventListener('click', () => {
    stopSearching();
    leaveOnline();
    searchPaused = false;
    startGame('bot', 'normal', shapeFor(lastSearch));
  });

  // A phone in a pocket shouldn't be matched with someone who then waits
  // for a player who isn't there. Leaving the app stops the search, and
  // coming back to the search screen starts it again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (!searching) return;
      stopSearching();
      leaveOnline();
      searchPaused = true;
    } else if (searchPaused && !menuEl.hidden && !menuPages.search.hidden && lastSearch) {
      startSearching(lastSearch.board, lastSearch.size);
    }
  });

  // The board and size to search for, all on one screen: tap a choice in
  // each row, then Find a Match. Remembered until the app closes.
  const globalChoice = { board: 'classic', size: 8 };

  function renderGlobal() {
    const n = globalChoice.size;
    const choice = (attr, value, picture, name, note, on) =>
      `<button type="button" class="choice" data-${attr}="${value}" aria-pressed="${on}">${picture}
        <b>${name}</b><small>${note}</small></button>`;
    // The board pictures follow the size picked below them.
    document.getElementById('global-board').innerHTML =
      choice('board', 'classic', boardPicture(n), 'Classic', 'The usual board', globalChoice.board === 'classic') +
      choice('board', 'random', `<span class="mystery">${boardPicture(n)}</span>`, 'Random Shape',
        'A surprise', globalChoice.board === 'random');
    document.getElementById('global-size').innerHTML = BOARD_SIZES.map(({ name, size }) =>
      choice('size', size, boardPicture(size), name, `${size}&times;${size}`, globalChoice.size === size)
    ).join('');
  }

  document.getElementById('open-global').addEventListener('click', () => {
    renderGlobal();
    showMenuPage('global');
  });
  menuPages.global.addEventListener('click', (e) => {
    const pick = e.target.closest('.choice');
    if (!pick) return;
    if (pick.dataset.board) globalChoice.board = pick.dataset.board;
    if (pick.dataset.size) globalChoice.size = Number(pick.dataset.size);
    renderGlobal();
  });
  document.getElementById('find-match').addEventListener('click', () =>
    startSearching(globalChoice.board, globalChoice.size));

  // Both players' Game Center accounts, face to face, as a match begins.
  // Each is { name, photo }, where photo is an image URL, or nothing for
  // their first letter instead. Resolves once it's gone and the game can
  // start.
  let versusId = 0;

  function showVersus(you, them, shape, ms = 2600) {
    const el = document.getElementById('versus');
    fillVersus('you', you);
    fillVersus('them', them);
    const { name, size } = SHAPES[shape];
    el.querySelector('.versus-board').textContent = `${name} · ${size}×${size}`;
    el.classList.remove('show');
    el.hidden = false;
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
    const mine = ++versusId;
    return new Promise((resolve) => setTimeout(() => {
      if (mine === versusId) el.hidden = true;
      resolve();
    }, ms));
  }

  function fillVersus(side, player) {
    const el = document.getElementById('versus');
    const avatar = el.querySelector(`.${side} .versus-avatar`);
    avatar.style.backgroundImage = player.photo ? `url("${player.photo}")` : '';
    avatar.textContent = player.photo ? '' : (player.name.trim()[0] || '?').toUpperCase();
    el.querySelector(`.${side} .versus-name`).textContent = player.name;
  }

  function hideVersus() {
    versusId++;
    document.getElementById('versus').hidden = true;
  }

  // ---------- Settings ----------

  // The privacy policy, which the App Store wants reachable from inside the
  // app. Purchases are only ever offered in the app (see shop.js).
  const PRIVACY_URL = 'https://gaslaksen.github.io/checkers/privacy.html';

  const soundToggle = document.getElementById('toggle-sound');
  const effectsToggle = document.getElementById('toggle-effects');
  const adsToggle = document.getElementById('toggle-ads');
  const tilesToggle = document.getElementById('toggle-tiles');
  const playerIdBtn = document.getElementById('player-id');
  const removeAdsBtn = document.getElementById('remove-ads');
  const restoreBtn = document.getElementById('restore-purchases');
  const adPrivacyBtn = document.getElementById('ad-privacy');
  const shopStatus = document.getElementById('shop-status');

  // Settings opens from any menu, and Back goes to whichever one that was.
  function showSettings() {
    const from = Object.keys(menuPages).find((name) => !menuPages[name].hidden) || 'main';
    menuPages.settings.querySelector('[data-back]').dataset.back = from;
    shopSays('');
    showMenuPage('settings');
    renderSettings();
  }

  function renderSettings() {
    const on = Store.get('sound');
    soundToggle.setAttribute('aria-checked', String(on));
    effectsToggle.setAttribute('aria-checked', String(Store.get('effects')));
    tilesToggle.setAttribute('aria-checked', String(Store.get('tiles')));
    adsToggle.hidden = !Ads.isAdmin();
    adsToggle.setAttribute('aria-checked', String(!Store.get('adsOff')));
    // Your Game Center ID, beside How to Play while Settings is open: what
    // to send if you're to be made an admin.
    const id = GameCenter.id();
    playerIdBtn.hidden = !id || menuPages.settings.hidden;
    if (id) playerIdBtn.innerHTML = `<small>Your ID · tap to copy</small><code>${escapeHtml(id)}</code>`;
    removeAdsBtn.hidden = !Shop.canBuy();
    if (Shop.price()) removeAdsBtn.querySelector('small').textContent = `No more ads between games · ${Shop.price()}`;
    restoreBtn.hidden = !Shop.canRestore();
    adPrivacyBtn.hidden = !AdMob?.needsPrivacyChoices();
    const privacy = document.getElementById('privacy-policy');
    privacy.hidden = !PRIVACY_URL;
    if (PRIVACY_URL) privacy.href = PRIVACY_URL;
  }

  function shopSays(text, error = false) {
    shopStatus.textContent = text;
    shopStatus.classList.toggle('error', error);
  }

  // Turning it on, you hear the tap that did it; turning it off, you don't.
  soundToggle.addEventListener('click', () => {
    const on = !Store.get('sound');
    Store.set('sound', on);
    Sound.setEnabled(on);
    AdMob?.setMuted(!on);
    renderSettings();
  });

  // Special tiles in bot games (the next one: a game under way keeps what
  // it started with).
  tilesToggle.addEventListener('click', () => {
    Store.set('tiles', !Store.get('tiles'));
    renderSettings();
  });

  // Admins only: ads on or off.
  adsToggle.addEventListener('click', () => {
    if (!Ads.isAdmin()) return;
    Store.set('adsOff', !Store.get('adsOff'));
    renderSettings();
  });

  playerIdBtn.addEventListener('click', async () => {
    const id = GameCenter.id();
    if (!id) return;
    try {
      await navigator.clipboard.writeText(id);
      shopSays('Copied your Game Center ID.');
    } catch (e) {
      shopSays(`Your Game Center ID is ${id}`);
    }
  });
  GameCenter.ready.then(renderSettings); // the ID arrives once signed in

  // The spells over the board and the glowing power-up buttons.
  const showEffects = () => document.body.classList.toggle('effects-off', !Store.get('effects'));
  effectsToggle.addEventListener('click', () => {
    Store.set('effects', !Store.get('effects'));
    showEffects();
    renderSettings();
  });

  // Apple shows its own sheet for paying; these buttons wait for it.
  let shopping = false;
  async function shop(button, action, results) {
    if (shopping) return;
    shopping = true;
    button.disabled = true;
    shopSays('');
    const result = await action();
    shopping = false;
    button.disabled = false;
    renderSettings();
    const [text, error] = results[result] || ['', false];
    shopSays(text, error);
  }

  removeAdsBtn.addEventListener('click', () => shop(removeAdsBtn, Shop.buy, {
    purchased: ['Ads removed. Thank you!'],
    pending: ['Waiting for approval. Ads go once it comes through.'],
    failed: ["That didn't go through. Try again in a bit.", true],
  }));

  restoreBtn.addEventListener('click', () => shop(restoreBtn, Shop.restore, {
    restored: ['Remove Ads is back. Thank you!'],
    nothing: ['No purchases found for this Apple ID.'],
    failed: ["Couldn't reach the App Store. Try again in a bit.", true],
  }));

  adPrivacyBtn.addEventListener('click', () => AdMob?.showPrivacyChoices());

  // A purchase can finish later (a parent approving it), or the App Store
  // can find one when the app opens.
  Shop.onChange(renderSettings);

  Sound.setEnabled(Store.get('sound'));
  showEffects();
  // The app's saved settings arrive a moment after it opens. Only then is
  // today's free reroll given, so it's added to what was saved, and again
  // whenever a game starts, for an app left open past midnight.
  let settingsLoaded = false;
  Store.ready.then(() => {
    settingsLoaded = true;
    giveDailyReroll();
    Sound.setEnabled(Store.get('sound'));
    showEffects();
    renderSettings();
  });

  // ---------- Game review ----------

  // After a game against the bot or on one device, a replay of it, with the
  // bot's opinion of every move the players on this device made. It plays
  // through by itself, slowing down at each mistake to show the move made
  // (red) and a better one (green), and waits there until you go on. In the
  // app it costs watching an ad; on the website it's free.

  const reviewBtn = document.getElementById('review-game');
  const reviewBar = document.getElementById('review');
  const reviewCaption = document.getElementById('review-caption');
  const reviewPlayBtn = document.getElementById('review-play');
  const reviewLines = document.getElementById('review-lines');
  const REVIEW_STEP_MS = 900; // an ordinary turn
  // How long the bot thinks about each move: longer in the background, where
  // the replay doesn't wait on it, than on the page itself.
  const REVIEW_THINK_MS = { worker: 1500, page: 450 };
  // How much of your chance of winning a slip throws away (see
  // Bot.winChance): from a piece or so in a close game, down to a nudge.
  const SLIPS = [
    { min: 0.22, kind: 'blunder', name: 'Blunder' },
    { min: 0.12, kind: 'mistake', name: 'Mistake' },
    { min: 0.06, kind: 'inaccuracy', name: 'Inaccuracy' },
  ];

  // The turn being played, started on its first step.
  function noteTurn() {
    if (!turnRecord) turnRecord = { color: game.turn, before: game.snapshot(), action: null, hops: [] };
    return turnRecord;
  }

  const reviewable = () => (mode === 'bot' || mode === 'local') && history.some((t) => isHuman(t.color));

  function showReviewOffer() {
    reviewBtn.hidden = !reviewable();
    document.getElementById('review-cost').textContent = Ads.available('review')
      ? 'Watch an ad to see your mistakes'
      : 'See where you went wrong';
  }

  reviewBtn.addEventListener('click', async () => {
    if (Ads.available('review')) {
      reviewBtn.disabled = true;
      const watched = await Ads.rewarded('review');
      reviewBtn.disabled = false;
      if (!watched) return;
    }
    startReview();
  });

  function startReview() {
    const turns = history.slice();
    review = {
      turns,
      final: game.snapshot(),
      notes: [], // per turn: a verdict, or null for a fine move
      at: -1,
      playing: true,
      timers: [],
      waiting: null, // a turn whose verdict hasn't come back yet
    };
    hideResult();
    reviewBar.hidden = false;
    gameEl.classList.add('reviewing');
    analyse(review);
    reviewStep(0);
  }

  // Sends every turn to be judged, one after another, while the replay
  // starts. Away from the page in a worker where there is one.
  function analyse(r) {
    const jobs = r.turns.map((t, i) => i).filter((i) => isHuman(r.turns[i].color));
    const judged = (i, result) => {
      if (review !== r) return;
      r.notes[i] = verdict(r.turns[i], result);
      if (r.waiting === i) {
        r.waiting = null;
        reviewStep(i);
      }
    };
    const onPage = (list) => {
      const [i, ...rest] = list;
      if (i === undefined || review !== r) return;
      const before = new CheckersGame();
      before.restore(r.turns[i].before);
      const after = new CheckersGame();
      after.restore(r.turns[i].after);
      game.restore(game.snapshot()); // keep the board size the game's own
      judged(i, Bot.reviewTurn(before, after, { timeLimit: REVIEW_THINK_MS.page }));
      setTimeout(() => onPage(rest), 30);
    };
    let worker = null;
    try {
      worker = new Worker('review-worker.js');
    } catch (e) {
      worker = null;
    }
    if (!worker) {
      onPage(jobs);
      return;
    }
    r.worker = worker;
    const sent = new Set(jobs);
    worker.onmessage = ({ data }) => {
      sent.delete(data.id);
      judged(data.id, data.result);
    };
    worker.onerror = () => { // no worker after all: carry on here
      worker.terminate();
      onPage([...sent]);
    };
    for (const i of jobs) {
      const { before, after } = r.turns[i];
      worker.postMessage({ id: i, before, after, timeLimit: REVIEW_THINK_MS.worker });
    }
  }

  // The bot's view of one turn, in words.
  function verdict(turn, result) {
    if (!result) return null;
    const { bestChance, playedChance } = result;
    let slip = SLIPS.find((x) => bestChance - playedChance >= x.min);
    if (!slip) return null;
    const played = turn.hops.filter((h) => h.capture).length;
    const n = result.bestCaptures;
    let why;
    if (bestChance === 1 && result.playedScore >= 100) {
      // Still a piece or more ahead, just not winning as fast: worth a
      // mention, no more.
      slip = SLIPS[SLIPS.length - 1];
      why = 'There was a quicker way to win.';
    } else if (bestChance === 1) {
      why = 'You had a way to win from here.';
    } else if (playedChance === 0) {
      why = 'This let the other side force a win.';
    } else if (n > played) {
      why = n === 1 ? 'You could have jumped a piece.' : `You could have jumped ${n} pieces.`;
    } else if (result.threatened) {
      why = 'This left a piece open to a jump.';
    } else if (result.best.action) {
      why = `Using ${ABILITY_INFO[result.best.action.ability].name} here was stronger.`;
    } else {
      why = 'There was a stronger move.';
    }
    return { ...slip, why, best: result.best };
  }

  // Timers belonging to the replay, so going to another move stops them.
  function later(r, ms, fn) {
    r.timers.push(setTimeout(() => {
      if (review === r) fn();
    }, ms));
  }
  function stopTimers(r) {
    r.timers.forEach(clearTimeout);
    r.timers = [];
  }

  // Shows turn `i`: the board before it, then the move being made. At a
  // slip it slows down: your move with a red arrow, then the board goes back
  // and the better move plays out, power-up and all, with a green arrow
  // (yellow where it jumps). Then it waits for you.
  function reviewStep(i) {
    const r = review;
    if (!r) return;
    stopTimers(r);
    if (i >= r.turns.length) {
      reviewSummary();
      return;
    }
    r.at = Math.max(0, i);
    const turn = r.turns[r.at];
    if (isHuman(turn.color) && r.notes[r.at] === undefined) {
      r.waiting = r.at; // carries on when its verdict arrives
      showPosition(turn.before);
      captionFor(turn, 'Looking at this move…');
      return;
    }
    const note = r.notes[r.at];
    gameEl.classList.toggle('slow-moves', !!note);
    showPosition(turn.before);
    captionFor(turn, null);
    later(r, note ? 900 : 300, () => {
      showPosition(turn.after, pathOf(turn));
      if (turn.action) abilityEffect(turn.action);
      if (!note) {
        if (r.playing) later(r, REVIEW_STEP_MS, () => reviewStep(r.at + 1));
        return;
      }
      setPlaying(false);
      drawPath(pathOf(turn), 'played');
      captionFor(turn, note, 'played');
      later(r, 2200, () => showBetter(r, turn, note));
    });
  }

  // Plays the better move from the board as it was before yours.
  function showBetter(r, turn, note) {
    const { action, hops } = note.best;
    showPosition(turn.before);
    captionFor(turn, note, 'better');
    let at = 600;
    if (action) {
      later(r, at, () => {
        game.useAbility(action);
        render();
        abilityEffect(action);
        if (action.dest && !hops.length) drawPath([action.select, action.dest], 'better');
        else drawRing(action.dest || action.select, 'better');
      });
      at += 1000;
    }
    if (!hops.length) return;
    later(r, at, () => {
      const path = [hops[0].from, ...hops.map((h) => h.to)];
      drawPath(path, hops.some((h) => h.capture) ? 'jump' : 'better');
      for (const h of hops) if (h.capture) drawRing(h.capture, 'jump');
    });
    hops.forEach((hop, k) => {
      later(r, at + 500 + k * 550, () => {
        game.move(hop);
        lastPath = [hops[0].from, ...hops.slice(0, k + 1).map((h) => h.to)];
        render();
      });
    });
  }

  function showPosition(state, path = []) {
    clearArrows();
    game.restore(state);
    lastPath = path;
    selected = null;
    render();
  }

  // The squares a turn went through, for the highlight and the arrows.
  function pathOf({ action, hops }) {
    if (hops.length) return [hops[0].from, ...hops.map((h) => h.to)];
    if (action) return action.dest ? [action.select, action.dest] : [action.select];
    return [];
  }

  // phase: 'played' while your move shows, 'better' while the better one does.
  function captionFor(turn, note, phase = 'played') {
    const r = review;
    const who = mode === 'local' ? label(turn.color) : isHuman(turn.color) ? 'You' : botName();
    const count = `<span class="review-count">Move ${r.at + 1} of ${r.turns.length} · ${who}</span>`;
    if (!note) {
      reviewCaption.innerHTML = count;
    } else if (typeof note === 'string') {
      reviewCaption.innerHTML = count + note;
    } else {
      const jump = note.best.hops.some((h) => h.capture);
      const key = phase === 'played'
        ? '<i class="played"></i> your move'
        : `<i class="${jump ? 'jump' : 'better'}"></i> a better move${jump ? ' (a jump)' : ''}`;
      reviewCaption.innerHTML = `${count}<b class="${note.kind}">${note.name}</b> ${note.why}
        <span class="review-key">${key}</span>`;
    }
  }

  // An arrow along a path of squares: 'played' (red), 'better' (green) or
  // 'jump' (yellow).
  function drawPath(path, kind) {
    if (path.length < 2) {
      if (path.length) drawRing(path[0], kind);
      return;
    }
    const points = path.map((sq) => centre(sq).join(',')).join(' ');
    reviewLines.insertAdjacentHTML('beforeend',
      `<polyline points="${points}" class="${kind}" marker-end="url(#head-${kind})" />`);
  }

  // A ring on one square: where a power-up was aimed, or a piece jumped.
  function drawRing(square, kind) {
    const [x, y] = centre(square);
    reviewLines.insertAdjacentHTML('beforeend',
      `<circle cx="${x}" cy="${y}" r="${38 / SIZE}" class="${kind}" />`);
  }

  function clearArrows() {
    reviewLines.innerHTML = '';
  }

  function reviewSummary() {
    const r = review;
    stopTimers(r);
    showPosition(r.final);
    gameEl.classList.remove('slow-moves');
    const counts = {};
    for (const note of r.notes) if (note) counts[note.kind] = (counts[note.kind] || 0) + 1;
    const parts = SLIPS.filter((s) => counts[s.kind])
      .map((s) => `${counts[s.kind]} ${s.name.toLowerCase()}${counts[s.kind] === 1 ? '' : 's'}`);
    reviewCaption.innerHTML = parts.length
      ? `<b>Review done.</b> ${parts.join(', ')}. Tap ⏮ to go back through them.`
      : '<b>Review done.</b> No mistakes found. Nicely played!';
    setPlaying(false);
    r.at = r.turns.length;
  }

  function setPlaying(on) {
    if (!review) return;
    review.playing = on;
    reviewPlayBtn.textContent = on ? '⏸' : '▶';
    reviewPlayBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
  }

  reviewPlayBtn.addEventListener('click', () => {
    if (!review) return;
    if (review.playing) {
      stopTimers(review);
      setPlaying(false);
      return;
    }
    setPlaying(true);
    reviewStep(review.at >= review.turns.length ? 0 : review.at + 1);
  });
  document.getElementById('review-next').addEventListener('click', () => {
    if (review) reviewStep(review.at + 1);
  });
  document.getElementById('review-prev').addEventListener('click', () => {
    if (!review) return;
    setPlaying(false);
    reviewStep(Math.max(0, review.at - 1));
  });
  document.getElementById('review-exit').addEventListener('click', () => {
    const r = review;
    if (!r) return;
    endReview();
    showResult({ again: true });
  });

  // Back to the finished game, as it was.
  function endReview() {
    const r = review;
    if (!r) return;
    review = null;
    stopTimers(r);
    r.worker?.terminate();
    reviewBar.hidden = true;
    gameEl.classList.remove('reviewing', 'slow-moves');
    clearArrows();
    game.restore(r.final);
    lastPath = [];
    render();
  }

  // ---------- Notices ----------

  // A note that drops in at the top of the screen for a few seconds, over
  // whatever's showing. Tapping it puts it away sooner.
  const noticeEl = document.getElementById('notice');
  let noticeTimer = null;
  function notify(html, ms = 4000) {
    noticeEl.innerHTML = html;
    noticeEl.classList.remove('leaving');
    noticeEl.hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(hideNotice, ms);
  }
  function hideNotice() {
    clearTimeout(noticeTimer);
    noticeEl.classList.add('leaving');
    noticeTimer = setTimeout(() => { noticeEl.hidden = true; }, 300);
  }
  noticeEl.addEventListener('click', hideNotice);

  // Today's free reroll, with a notice when one is given.
  function giveDailyReroll() {
    if (!Store.dailyReroll()) return;
    const held = Store.get('rerolls');
    notify(`<span class="notice-icon" aria-hidden="true">🎲</span>
      <span><b>Daily reroll!</b><small>You have ${held} free ${held === 1 ? 'reroll' : 'rerolls'}
      (you can keep up to ${Store.MAX_REROLLS})</small></span>`);
    Sound.play('rewardRare');
  }

  // ---------- Installing to the home screen ----------

  const installBtn = document.getElementById('install-app');
  let installPrompt = null;

  // Chrome and friends offer this; iOS doesn't, so there the guide explains
  // the Share → Add to Home Screen route instead. The app is already installed.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (IS_APP) return;
    installPrompt = e;
    installBtn.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    installBtn.hidden = true;
  });

  // The app carries its own copy of every file, so it has no use for one.
  if ('serviceWorker' in navigator && !IS_APP) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {
        // Offline play just won't be available; the game still works.
      });
    });
  }

  // ---------- Quick reactions ----------

  const reactionsEl = document.getElementById('reactions');

  for (const btn of document.querySelectorAll('.react-toggle')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!reactionsEl.hidden) {
        reactionsEl.hidden = true;
        return;
      }
      // Open it next to whichever button was tapped.
      const box = btn.getBoundingClientRect();
      reactionsEl.hidden = false;
      const menu = reactionsEl.getBoundingClientRect();
      const below = box.bottom + 8 + menu.height < innerHeight;
      reactionsEl.style.top = `${below ? box.bottom + 8 : box.top - menu.height - 8}px`;
      reactionsEl.style.left = `${Math.max(8, Math.min(box.right - menu.width, innerWidth - menu.width - 8))}px`;
    });
  }

  reactionsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-react]');
    if (!btn) return;
    reactionsEl.hidden = true;
    showReaction(myColor, btn.dataset.react);
    if (mode === 'online') Net.send({ type: 'react', emoji: btn.dataset.react });
  });

  document.addEventListener('click', (e) => {
    if (!reactionsEl.hidden && !e.target.closest('.reactions, .react-toggle')) reactionsEl.hidden = true;
  });

  // Floats an emoji up from that player's panel.
  function showReaction(color, emoji) {
    if (typeof emoji !== 'string' || emoji.length > 8) return;
    const el = document.createElement('div');
    el.className = 'reaction-float';
    el.textContent = emoji;
    panelEls[color].appendChild(el);
    Sound.play('click');
    setTimeout(() => el.remove(), 1700);
  }

  // ---------- The bot reacting ----------

  // Sparse on purpose: a bot that reacts to everything is annoying.
  const BOT_REACTIONS = {
    bigTurn: ['🎉', '😂', '👍'],      // it took two or more of your pieces
    cheated: ['😂', '👍'],            // the Too Easy Bot, enjoying itself
    crowned: ['🎉', '👍'],
    youHitBack: ['😮', '🤔'],         // you took two or more of its pieces
    youTookOne: ['🤔', '😮'],
    won: ['🎉', '👍'],
    lost: ['😅', '👍'],
  };
  const REACT_CHANCE = { easy: 0.5, normal: 0.35, hard: 0.25, randy: 1, tooeasy: 0.5 };
  const REACT_COOLDOWN = 8000;
  const ALL_REACTIONS = ['👍', '😂', '😮', '😅', '🎉', '🤔'];

  let lastBotReaction = 0;
  let turnCaptures = 0; // pieces taken during the turn being played
  let turnPromoted = false;
  let lastActor = null;

  function botReact(kind, { always = false } = {}) {
    if (mode !== 'bot' || game.drawn) return;
    const now = Date.now();
    if (!always) {
      if (now - lastBotReaction < REACT_COOLDOWN) return;
      if (Math.random() > (botMad ? 0.8 : REACT_CHANCE[botLevel] ?? 0.3)) return;
    }
    const pool = kind === 'randy' ? ALL_REACTIONS : BOT_REACTIONS[kind];
    lastBotReaction = now;
    const emoji = pool[Math.floor(Math.random() * pool.length)];
    const mySession = session;
    // A beat later, so it lands after the move it's reacting to — and not
    // while a full-screen dialog is covering the board, where you'd miss it.
    const show = (waited) => {
      if (mySession !== session) return;
      if (dialogOpen() && waited < 20000) {
        setTimeout(() => show(waited + 300), 300);
        return;
      }
      showReaction(BOT_COLOR, emoji);
    };
    setTimeout(() => show(0), 500 + Math.random() * 500);
  }

  const dialogOpen = () =>
    !rewardEl.hidden || !resultEl.hidden || !confirmEl.hidden || !guideEl.hidden;

  // Called when a turn ends, with the counts from that turn.
  function botReactToTurn() {
    if (mode !== 'bot') return;
    if (botLevel === 'randy') { // reacts to everything and nothing
      if (Math.random() < 0.6) botReact('randy', { always: true });
      return;
    }
    if (lastActor === BOT_COLOR) {
      if (turnCaptures >= 2) botReact('bigTurn');
      else if (turnPromoted) botReact('crowned');
    } else if (turnCaptures >= 2) {
      botReact('youHitBack');
    } else if (turnCaptures === 1) {
      botReact('youTookOne');
    }
  }

  // ---------- Choosing a reward ----------

  const rewardEl = document.getElementById('reward');
  let rewardPick = null; // the ability chosen, while deciding what it replaces
  let rewardColor = null; // who is choosing
  let rewardKey = null; // the offer on screen, so it isn't rebuilt needlessly
  // A beat before the chooser covers the board, so whatever earned it — your
  // own jump, or the Too Easy Bot blowing a piece up — is seen first.
  const REWARD_DELAY = 1000;
  let rewardWaitKey = null; // the offer being waited on
  let rewardTimer = null;

  document.getElementById('reward-skip').addEventListener('click', () => sendReward(null));
  document.getElementById('reward-reroll').addEventListener('click', rerollReward);
  document.getElementById('reward-options').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ability]');
    if (btn) pickReward(btn.dataset.ability);
  });
  document.getElementById('reward-held').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ability]');
    if (btn) sendReward(rewardPick, btn.dataset.ability);
  });

  const optionButton = (id) => {
    const info = ABILITY_INFO[id];
    // Just the icon and name, to keep them small; what it does is in the
    // ability guide (the ?), and shows on hover.
    return `<button type="button" class="reward-option tier-${tierOf(id)}" data-ability="${id}" title="${info.help}">
      <span class="icon icon-${id}" aria-hidden="true">${info.icon}</span>
      <span class="name">${info.name}</span></button>`;
  };

  // Shows the choice when one is waiting for whoever is playing on this device.
  // Whoever on this device has a reward waiting — usually the player who just
  // jumped, so they choose straight away instead of waiting for their opponent.
  function rewardChooser() {
    if (review || connectionLost || game.over) return null; // the jump that wins needs no reward
    if (game.chainPiece) return null; // not mid multi-jump: the choices come after (see canAct)
    for (const color of [lastActor, game.turn, opponent(game.turn)]) {
      if (color && isHuman(color) && game.pendingReward(color)) return color;
    }
    return null;
  }

  function hideReward() {
    clearTimeout(rewardTimer);
    rewardTimer = null;
    rewardWaitKey = null;
    rewardKey = null;
    rewardPick = null;
    rewardEl.hidden = true;
  }

  const rewardKeyFor = (color, offer) => `${color}:${offer.tier}:${offer.options.join(',')}`;

  function maybeShowReward() {
    const color = rewardChooser();
    const offer = color && game.pendingReward(color);
    if (!offer) {
      hideReward();
      return;
    }
    // Already showing this same offer? Leave it alone — rebuilding would
    // undo a half-made choice when the other player's move arrives.
    const key = rewardKeyFor(color, offer);
    if (!rewardEl.hidden && rewardKey === key) return;
    // A new offer waits a second, then renders again and falls through here.
    if (rewardWaitKey !== key) {
      rewardWaitKey = key;
      clearTimeout(rewardTimer);
      const mySession = session;
      rewardTimer = setTimeout(() => {
        rewardTimer = null;
        if (mySession === session) render();
      }, REWARD_DELAY);
    }
    if (rewardTimer) return;
    rewardKey = key;
    rewardPick = null;
    rewardColor = color;
    // On one device, turn it around for whoever is sitting opposite.
    rewardEl.classList.toggle('flip', mode === 'local' && color === BLACK);
    const full = game.tierCount(offer.color, offer.tier) >= TIER_LIMITS[offer.tier];
    document.getElementById('reward-sub').textContent = full
      ? `Your ${TIER_NAME[offer.tier]} slots are full — take one of these in place of one you hold, or keep what you have.`
      : `You earned ${offer.tier === 'epic' ? 'an' : 'a'} ${TIER_NAME[offer.tier]} ability. Pick one.`;
    document.getElementById('reward-options').classList.remove('rerolled');
    document.getElementById('reward-options').innerHTML = offer.options.map(optionButton).join('');
    document.getElementById('reward-swap').hidden = true;
    rerollBtn.hidden = !canReroll(color);
    rerollBtn.disabled = false;
    labelReroll();
    document.getElementById('reward-skip').textContent = full ? 'Keep what I have' : 'No thanks';
    rewardEl.hidden = false;
  }

  function pickReward(ability) {
    const offer = game.pendingReward(rewardColor);
    if (!offer) return;
    if (game.tierCount(offer.color, offer.tier) < TIER_LIMITS[offer.tier]) {
      sendReward(ability);
      return;
    }
    // That tier is full, so something has to go.
    rewardPick = ability;
    rerollBtn.hidden = true;
    const held = ABILITY_IDS.filter((id) => tierOf(id) === offer.tier && game.inventory[offer.color][id] > 0);
    document.getElementById('reward-held').innerHTML = held.map(optionButton).join('');
    document.getElementById('reward-swap').hidden = false;
  }

  // Rerolling swaps the pair on offer for a different one. It's paid for
  // with a free reroll, one for each day you play (see Store.dailyReroll),
  // or, in the app with none left, by watching an ad. Against the bot or on
  // one device only: online, everyone gets the rewards they're dealt.
  const rerollBtn = document.getElementById('reward-reroll');
  const freeRerolls = () => Store.get('rerolls');
  const canReroll = (color) => mode !== 'online' && game.canReroll(color)
    && (freeRerolls() > 0 || Ads.adFree() || Ads.available('rewarded'));

  function labelReroll() {
    const free = freeRerolls();
    rerollBtn.innerHTML = free > 0
      ? `🎲 Reroll <small>· ${free} free</small>`
      : Ads.adFree() ? '🎲 Reroll' : '🎲 Reroll <small>· watch an ad</small>';
  }

  async function rerollReward() {
    const color = rewardColor;
    const mySession = session;
    const free = freeRerolls() > 0;
    if (!free && !Ads.adFree()) {
      rerollBtn.disabled = true;
      const watched = await Ads.rewarded('reroll');
      rerollBtn.disabled = false;
      if (!watched || mySession !== session || rewardColor !== color || rewardEl.hidden) return;
    }
    const offer = game.rerollReward(color);
    if (!offer) return;
    if (free) Store.update('rerolls', (n) => n - 1);
    showRerolled(color, offer);
  }

  // Straight to the new pair, without the beat a new offer waits.
  function showRerolled(color, offer) {
    rewardWaitKey = rewardKeyFor(color, offer);
    rewardKey = null;
    maybeShowReward();
    const options = document.getElementById('reward-options');
    options.classList.remove('rerolled');
    void options.offsetWidth; // restart the animation
    options.classList.add('rerolled');
    Sound.play(`reward${capitalize(offer.tier)}`);
  }

  function sendReward(ability, replace = null) {
    if (isGuest()) {
      Net.send({ type: 'intent', kind: 'reward', ability, replace });
      const offer = game.pendingReward(myColor);
      if (ability && offer) Sound.play(`reward${capitalize(offer.tier)}`);
      rewardEl.hidden = true;
      pendingIntent = true;
      return;
    }
    startTurnEvents(rewardColor);
    applyReward(rewardColor, ability, replace);
    broadcast();
    scheduleBot(); // the bot was waiting for this
  }

  // Applies a choice and says what happened, wherever it came from.
  function applyReward(color, ability, replace) {
    const result = game.chooseReward(color, ability, replace);
    if (!result) return false;
    if (color === rewardColor) rewardEl.hidden = true; // not someone else's choice
    if (result.ability) {
      const info = ABILITY_INFO[result.ability];
      sfx(`reward${capitalize(result.tier)}`);
      const swapped = result.replaced ? ` instead of ${ABILITY_INFO[result.replaced].name}` : '';
      toast(`${label(color)} took ${iconTag(result.ability)} ${info.name}${swapped}`, result.tier);
    } else {
      toast(`${label(color)} passed on a ${TIER_NAME[result.tier]} ability`, result.tier);
    }
    render();
    return true;
  }

  // ---------- Ability guide ----------

  const guideEl = document.getElementById('guide');
  document.getElementById('guide-close').addEventListener('click', () => { guideEl.hidden = true; });

  // The smiley in the rules is a door, but only while you're in the menu —
  // during a game it's just a smiley.
  document.getElementById('guide-body').addEventListener('click', (e) => {
    if (!e.target.closest('.guide-smiley') || !gameEl.hidden) return;
    guideEl.hidden = true;
    screenFlash('tint-gold');
    Sound.play('glitch');
    showMenuPage('tooeasy');
  });

  const RULES = [
    'Red moves first. Tap one of your pieces, then a highlighted square.',
    'Jumping is optional — you never have to capture, and you can stop a multi-jump whenever you like.',
    'Reach the far row and your piece becomes a king, which can also move backwards.',
    'You win by capturing every enemy piece, or leaving your opponent with no move.',
    `It's a draw after 40 moves each with no capture and no new king.`,
    `You can send an emote too — tap the <span class="guide-smiley" role="img" aria-label="smiley face">🙂</span> at the top of the screen.`,
    'Playing online: one of you creates a game and shares the code, the other taps Join Game and types it in — like RNDY.',
    'Want a different board? Tap the two checkers above the title to switch them, and you can choose a board size and shape before each game.',
    'Special tiles turn up as you play. 🌀 Teleport pads: end a move on one and your piece warps to the other. 🪤 Traps hold a piece through its next turn. 🎁 Mystery boxes give you a power-up. A new tile glows for a turn before it works. In bot games you can switch them off in Settings.',
    // Only the website needs telling how to stay on your phone.
    !IS_APP && 'To keep it on your phone: Android — Install from the menu; iPhone — Share, then Add to Home Screen.',
  ].filter(Boolean);

  function showGuide(flip = false) {
    const rows = ['common', 'rare', 'epic'].map((tier) => {
      const list = ABILITY_IDS.filter((id) => tierOf(id) === tier).map((id) => {
        const info = ABILITY_INFO[id];
        return `<li><span class="guide-icon icon-${id}" aria-hidden="true">${info.icon}</span>
          <span><b>${info.name}</b> — ${info.help}</span></li>`;
      }).join('');
      return `<h3 class="guide-tier tier-${tier}">${TIER_NAME[tier]}
        <small>hold up to ${TIER_LIMITS[tier]}</small></h3><ul class="guide-list">${list}</ul>`;
    }).join('');

    document.getElementById('guide-body').innerHTML = `
      <h3 class="guide-tier">The game</h3>
      <ul class="guide-list plain">${RULES.map((r) => `<li>${r}</li>`).join('')}</ul>
      <h3 class="guide-tier">Abilities</h3>
      <p class="guide-intro">Every piece you jump earns a random ability:
        ${REWARD_TRACK.map((t) => TIER_NAME[t]).join(', ')}, then it repeats.
        Lose ${COMEBACK_EVERY} pieces and you get the next one anyway.
        You pick one of two, and you can use one ability per turn, at the start of your turn.</p>
      ${rows}`;
    guideEl.classList.toggle('flip', flip);
    guideEl.hidden = false;
    document.getElementById('guide-close').focus();
  }

  // ---------- Ability effects ----------

  const DISPLAY_MS = 130; // one step of a two-step slide
  const capitalize = (s) => s[0].toUpperCase() + s.slice(1);
  const soundFor = (ability) => {
    const name = `ability${capitalize(ability)}`;
    return Sound.names.includes(name) ? name : 'ability';
  };

  const transformFor = ([r, c]) => {
    const [dr, dc] = flipped ? [SIZE - 1 - r, SIZE - 1 - c] : [r, c];
    return `translate(${dc * 100}%, ${dr * 100}%)`;
  };

  const elementAt = ([r, c]) => {
    const piece = game.board[r][c];
    return piece ? pieceEls.get(piece.id) : null;
  };

  const discOf = (el) => el && el.querySelector('.disc');

  function animate(el, keyframes, options) {
    const disc = discOf(el);
    if (disc && disc.animate) disc.animate(keyframes, options);
  }

  // Slides a piece through each square in turn instead of straight to the end.
  function slidePath(el, path) {
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = transformFor(path[0]);
    void el.offsetWidth; // let the browser see the starting point
    el.style.transition = `transform ${DISPLAY_MS}ms ease-in`;
    el.style.transform = transformFor(path[1]);
    setTimeout(() => {
      el.style.transition = `transform ${DISPLAY_MS}ms ease-out`;
      el.style.transform = transformFor(path[2]);
    }, DISPLAY_MS);
    setTimeout(() => {
      el.style.transition = '';
    }, DISPLAY_MS * 2 + 40);
  }

  // Blinks a piece out where it was and back in where it's going.
  function teleport(el, from, to) {
    if (!el) return;
    el.style.transition = 'none';
    el.style.transform = transformFor(from);
    void el.offsetWidth;
    animate(el, [
      { opacity: 1, transform: 'scale(1)', filter: 'brightness(1)' },
      { opacity: 0, transform: 'scale(0.2)', filter: 'brightness(2.4)', offset: 0.42 },
      { opacity: 0, transform: 'scale(0.2)', filter: 'brightness(2.4)', offset: 0.58 },
      { opacity: 1, transform: 'scale(1)', filter: 'brightness(1)' },
    ], { duration: 420, easing: 'ease-in-out' });
    setTimeout(() => {
      el.style.transform = transformFor(to);
    }, 210);
    setTimeout(() => {
      el.style.transition = '';
    }, 450);
  }

  // ---- Spells: the flashier layer over the board (see .fx in style.css) ----

  const fxEl = document.getElementById('fx');
  const boardEl = document.querySelector('.board');
  // Power-Up Effects can be turned off in Settings.
  const effectsOff = () => !Store.get('effects');

  // One piece of an effect: a box the size of a square, placed like a piece,
  // gone after `ms`. `look` picks its colour: a tier, 'gold' or 'ice'.
  function fx(square, kind, ms = 1200, look = null) {
    const el = document.createElement('div');
    el.className = `fx-cell ${kind ? `fx-${kind}` : ''} ${look ? (TIER_NAME[look] ? `tier-${look}` : look) : ''}`;
    el.style.transform = transformFor(square);
    fxEl.appendChild(el);
    setTimeout(() => el.remove(), ms);
    return el;
  }

  // Particles flying out of a square. `rise` sends them upward instead of
  // all around; `spread` is how far, in squares.
  function burst(square, { count = 14, kind = '', look = null, spread = 1, rise = false, size = null, t = 800, char = '✦' } = {}) {
    const cell = fx(square, null, t + 400, look);
    for (let i = 0; i < count; i++) {
      const p = document.createElement('i');
      p.className = `fx-p ${kind}`;
      if (kind === 'star') p.textContent = char;
      const angle = rise
        ? (-90 + (Math.random() - 0.5) * 80) * Math.PI / 180
        : (i / count) * Math.PI * 2 + Math.random() * 0.6;
      const dist = (70 + Math.random() * 70) * spread;
      p.style.setProperty('--dx', (Math.cos(angle) * dist).toFixed(1));
      p.style.setProperty('--dy', (Math.sin(angle) * dist).toFixed(1));
      p.style.setProperty('--delay', `${Math.round(Math.random() * 120)}ms`);
      p.style.setProperty('--t', `${Math.round(t * (0.75 + Math.random() * 0.5))}ms`);
      if (kind === 'shard') p.style.setProperty('--spin', `${Math.round(angle * 180 / Math.PI + 90)}deg`);
      if (size) p.style.setProperty('--fx-size', `${size * (0.7 + Math.random() * 0.6)}cqw`);
      cell.appendChild(p);
    }
  }

  // A fading copy of a piece where it was. `side` sends it sliding off.
  function ghost(square, color, side = '') {
    if (!square || !color) return;
    const cell = fx(square, null, 700);
    const el = document.createElement('i');
    el.className = `fx-ghost ${color} ${side}`;
    cell.appendChild(el);
  }

  // Where a square's middle is on screen, as percentages across and down
  // the board.
  const centre = ([r, c]) => {
    const [dr, dc] = flipped ? [SIZE - 1 - r, SIZE - 1 - c] : [r, c];
    return [(dc + 0.5) * 100 / SIZE, (dr + 0.5) * 100 / SIZE];
  };

  // A bar from one square's middle to another's, for beams and trails.
  function bar(className, from, to, ms, delay = 0) {
    const [x1, y1] = centre(from);
    const [x2, y2] = centre(to);
    const el = document.createElement('div');
    el.className = className;
    el.style.left = `${x1}%`;
    el.style.top = `${y1}%`;
    el.style.width = `${Math.hypot(x2 - x1, y2 - y1)}%`;
    el.style.transform = `rotate(${Math.atan2(y2 - y1, x2 - x1)}rad)`;
    el.style.animationDelay = `${delay}ms`;
    fxEl.appendChild(el);
    setTimeout(() => el.remove(), ms + delay);
    return el;
  }

  // A piece dashing along a path: a streak of its colour behind it, with
  // fading copies of it strung along the way.
  function dash(path, color, stepMs) {
    if (!color) return;
    path.slice(1).forEach((to, i) => {
      const from = path[i];
      const delay = i * stepMs;
      bar(`fx-streak ${color}`, from, to, 520, delay);
      for (const f of [0, 0.35, 0.7]) {
        setTimeout(() => {
          const [r1, c1] = from;
          const [r2, c2] = to;
          ghost([r1 + (r2 - r1) * f, c1 + (c2 - c1) * f], color, 'dash');
        }, delay + f * stepMs);
      }
    });
  }

  // A shockwave thrown from one square at the next: a bright arc that flies
  // across and spreads.
  function blast(from, to) {
    const el = bar('fx-blast', from, to, 600);
    el.style.width = `${100 / SIZE}%`; // one square's travel, set in the CSS
  }

  // A line of light from one square's middle to another's.
  function beam(from, to) {
    const [x1, y1] = centre(from);
    const [x2, y2] = centre(to);
    const el = document.createElement('div');
    el.className = 'fx-beam';
    el.style.left = `${x1}%`;
    el.style.top = `${y1}%`;
    el.style.width = `${Math.hypot(x2 - x1, y2 - y1)}%`;
    el.style.transform = `rotate(${Math.atan2(y2 - y1, x2 - x1)}rad)`;
    fxEl.appendChild(el);
    setTimeout(() => el.remove(), 800);
  }

  // The whole board jolts, for the biggest spells.
  function shake(strength = 4) {
    boardEl.animate?.([
      { transform: 'translate(0, 0)' },
      { transform: `translate(${-strength}px, ${strength / 2}px)` },
      { transform: `translate(${strength}px, ${-strength / 2}px)` },
      { transform: `translate(${-strength / 2}px, 0)` },
      { transform: 'translate(0, 0)' },
    ], { duration: 360, easing: 'ease-out' });
  }

  // A golden pillar of light, a burst of stars and a jolt: a new king.
  let crownedByPowerUp = null; // the square the Crown power-up just used, if any
  function crownBurst(square) {
    if (effectsOff()) return;
    fx(square, 'circle', 1000, 'gold');
    fx(square, 'pillar', 1300, 'gold');
    fx(square, 'flare', 900, 'gold');
    setTimeout(() => {
      burst(square, { count: 22, kind: 'star', look: 'gold', size: 46, spread: 1.4 });
      fx(square, 'wave', 800, 'gold');
      shake(4);
    }, 220);
  }

  // The spell for a power-up, on top of the piece's own little animation.
  // Every one opens with a rune circle in its tier's colour.
  function spell(action, color) {
    if (effectsOff()) return;
    const { ability, select, dest } = action;
    const tier = tierOf(ability);
    const at = dest || select;
    // The dashes have their trail instead, and Push puts it round the pusher.
    if (!['sidestep', 'extraStep', 'retreat', 'push'].includes(ability)) fx(at, 'circle', 1000, tier);
    switch (ability) {
      case 'sidestep': // two squares sideways, through the one between
        dash([select, [select[0], (select[1] + dest[1]) / 2], dest], color, 110);
        burst(select, { count: 8, kind: 'dust', spread: 0.6, t: 600 });
        break;
      case 'extraStep': {
        const mid = middleSquare(select, dest);
        dash(mid ? [select, mid, dest] : [select, dest], color, DISPLAY_MS);
        burst(select, { count: 8, kind: 'dust', spread: 0.6, t: 600 });
        break;
      }
      case 'retreat': // one square diagonally backward
        dash([select, dest], color, 160);
        burst(select, { count: 8, kind: 'dust', spread: 0.6, t: 600 });
        break;
      case 'push': {
        // The piece doing the pushing is on the far side of the one pushed.
        const pusher = [2 * select[0] - dest[0], 2 * select[1] - dest[1]];
        fx(pusher, 'circle', 1000, tier);
        fx(pusher, 'wave', 800, tier);
        blast(pusher, select);
        setTimeout(() => {
          burst(dest, { count: 12, kind: 'dust', spread: 0.8, t: 700 });
          shake(2);
        }, 120);
        break;
      }
      case 'splitMove':
        ghost(dest, color, 'left');
        ghost(dest, color, 'right');
        burst(dest, { count: 12, look: tier, size: 14 });
        break;
      case 'shield':
        fx(select, 'dome', 900, 'ice');
        fx(select, 'flare', 900, 'ice');
        burst(select, { count: 14, kind: 'star', look: 'ice', size: 40, spread: 0.9 });
        break;
      case 'freeze':
        fx(select, 'wave', 800, 'ice');
        fx(select, 'flare', 900, 'ice');
        burst(select, { count: 18, kind: 'shard', look: 'ice', size: 24, spread: 1.1 });
        burst(select, { count: 6, kind: 'star', look: 'ice', size: 36, spread: 0.5, char: '❄' });
        break;
      case 'swap':
        fx(select, 'portal', 900, tier);
        fx(dest, 'portal', 900, tier);
        beam(select, dest);
        burst(select, { count: 10, look: tier, size: 14, spread: 0.7 });
        burst(dest, { count: 10, look: tier, size: 14, spread: 0.7 });
        break;
      case 'crown':
        crownBurst(select);
        break;
      case 'revive':
        fx(select, 'pillar', 1300, tier);
        setTimeout(() => {
          fx(select, 'halo', 1300, 'gold');
          fx(select, 'flare', 900, 'gold');
          burst(select, { count: 18, kind: 'star', look: 'gold', size: 36, rise: true, spread: 1.6, t: 1100 });
          shake(3);
        }, 250);
        break;
    }
  }

  // The empty square an Extra Step passes through: one diagonal step from
  // where it started, and one more to where it ends up.
  function middleSquare([sr, sc], [dr, dc]) {
    for (const [mr, mc] of [[sr - 1, sc - 1], [sr - 1, sc + 1], [sr + 1, sc - 1], [sr + 1, sc + 1]]) {
      const reachesEnd = Math.abs(mr - dr) === 1 && Math.abs(mc - dc) === 1;
      if (reachesEnd && game.isEmpty(mr, mc)) return [mr, mc];
    }
    return null;
  }

  // Runs the animation for an ability. Works out which pieces are involved
  // from the board as it is now, so it runs the same for both players online.
  function abilityEffect(action) {
    const { ability, select, dest } = action;
    const moved = dest ? elementAt(dest) : elementAt(select);
    const at = dest || select;
    // Whose piece did it: the one now on the square (for Freeze and Push,
    // the enemy's, which is the piece the spell lands on).
    spell(action, at && game.board[at[0]][at[1]] ? game.board[at[0]][at[1]].color : null);
    switch (ability) {
      case 'sidestep':
        animate(moved, [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(1.18, 0.85)', offset: 0.35 },
          { transform: 'scale(1, 1)' },
        ], { duration: 280, easing: 'ease-out' });
        break;

      case 'retreat':
        animate(moved, [
          { transform: 'rotate(0) translateY(0)' },
          { transform: 'rotate(-14deg) translateY(-8%)', offset: 0.4 },
          { transform: 'rotate(0) translateY(0)' },
        ], { duration: 320, easing: 'ease-out' });
        break;

      case 'extraStep': {
        const mid = middleSquare(select, dest);
        if (mid) slidePath(moved, [select, mid, dest]);
        animate(moved, [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(0.92, 1.1)', offset: 0.25 },
          { transform: 'scale(1.1, 0.9)', offset: 0.6 },
          { transform: 'scale(1, 1)' },
        ], { duration: DISPLAY_MS * 2 + 60, easing: 'ease-in-out' });
        break;
      }

      case 'swap':
        teleport(moved, select, dest);
        teleport(elementAt(select), dest, select);
        break;

      case 'splitMove': // a quick hop, with the real move still to come
        animate(moved, [
          { transform: 'translateY(0) scale(1)' },
          { transform: 'translateY(-12%) scale(1.08)', offset: 0.4 },
          { transform: 'translateY(0) scale(1)' },
        ], { duration: 260, easing: 'ease-out' });
        break;

      case 'push':
        if (moved) {
          moved.style.transition = 'transform 160ms cubic-bezier(0.2, 0.9, 0.3, 1.4)';
          setTimeout(() => { moved.style.transition = ''; }, 220);
        }
        animate(moved, [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(0.84, 1.14)', offset: 0.3 },
          { transform: 'scale(1, 1)' },
        ], { duration: 300, easing: 'ease-out' });
        break;

      case 'shield':
        animate(moved, [
          { transform: 'scale(1)', filter: 'brightness(1)' },
          { transform: 'scale(1.25)', filter: 'brightness(1.5)', offset: 0.4 },
          { transform: 'scale(1)', filter: 'brightness(1)' },
        ], { duration: 460, easing: 'ease-out' });
        break;

      case 'freeze':
        animate(moved, [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-6%)', offset: 0.2 },
          { transform: 'translateX(6%)', offset: 0.4 },
          { transform: 'translateX(-3%)', offset: 0.65 },
          { transform: 'translateX(0)' },
        ], { duration: 420, easing: 'ease-out' });
        break;

      case 'crown':
        crownedByPowerUp = `${select}`;
        animate(moved, [
          { transform: 'scale(1)', filter: 'brightness(1)' },
          { transform: 'scale(1.3)', filter: 'brightness(2)', offset: 0.35 },
          { transform: 'scale(1)', filter: 'brightness(1)' },
        ], { duration: 520, easing: 'ease-out' });
        break;

      case 'revive':
        animate(moved, [
          { opacity: 0, transform: 'scale(0.2)', filter: 'brightness(2.2)' },
          { opacity: 1, transform: 'scale(1.18)', filter: 'brightness(1.5)', offset: 0.65 },
          { opacity: 1, transform: 'scale(1)', filter: 'brightness(1)' },
        ], { duration: 520, easing: 'ease-out' });
        break;
    }
  }

  // ---------- Effects ----------

  // Plays a sound (and, in the app, the buzz that goes with it), and
  // remembers it for the other device when hosting online.
  function sfx(name) {
    if (soundBuffer) soundBuffer.push(name);
    Sound.play(name);
    Haptics.feel(name);
  }

  // The same, without passing it on: for what the other device already knows.
  function feedback(name) {
    Sound.play(name);
    Haptics.feel(name);
  }

  // Messages appear in a panel rather than over the board, so they never hide
  // the pieces (see renderPanel for which). They queue, so a burst of them
  // doesn't overwrite itself.
  const MESSAGE_MS = 1700;

  function toast(text, tier) {
    if (toastBuffer) toastBuffer.push({ text, tier }); // passed on to the other device
    messageQueue.push({ text, tier, id: ++messageId });
    if (!message) nextMessage();
  }

  function nextMessage() {
    message = messageQueue.shift() || null;
    renderPanel(RED);
    renderPanel(BLACK);
    if (!message) return;
    const mine = message.id;
    setTimeout(() => {
      if (message && message.id === mine) nextMessage();
    }, MESSAGE_MS);
  }

  // Big, centred, and gone again. For the one thing you mustn't miss.
  let announceId = 0;

  const hideAnnounce = () => {
    announceId++;
    document.getElementById('announce').hidden = true;
  };

  function announce(text, ms = 2400) {
    const el = document.getElementById('announce');
    el.textContent = text;
    el.classList.remove('show');
    el.hidden = false;
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
    const mine = ++announceId;
    setTimeout(() => {
      if (mine === announceId) el.hidden = true;
    }, ms);
  }

  function flash([r, c]) {
    const sq = squareEls[r][c];
    sq.classList.remove('flash');
    void sq.offsetWidth; // restart the animation
    sq.classList.add('flash');
    // Take it off once it's done. Left on, it replays whenever the board is
    // shown again, so the next game would open with old squares flashing.
    const done = (e) => {
      if (e.animationName !== 'flash') return;
      sq.classList.remove('flash');
      sq.removeEventListener('animationend', done);
    };
    sq.addEventListener('animationend', done);
  }
})();
