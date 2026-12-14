# Chaos Checkers

Checkers where jumping pieces earns you abilities.

**Play:** https://gaslaksen.github.io/checkers/

## Modes

- **Play vs Bot** — Easy, Normal or Hard.
- **Multiplayer → Same Device** — two players take turns on one screen. The top
  half of the screen is turned around for the player sitting opposite.
- **Multiplayer → Play Online** — one player creates a game and gets a 4-letter
  code; the other joins with it. The two browsers connect directly to each
  other, so there's no server and nothing to install. Quick emoji reactions
  included.
- **Global Play** — pick a board (Classic or a random shape, 8×8 or 10×10) and
  get matched with someone else looking for the same one. After 30 seconds
  with nobody around it offers the bot instead.

**How to Play** on the menu explains the rules and every ability, and
**Settings** turns the sound and the power-up effects on or off. The game installs to a phone home
screen and works offline against the bot.

## Rules

Standard American checkers, except **jumping is optional** — you never have to
capture, and you can stop a multi-jump whenever you like.

Every jump earns an ability — you pick one of two. Rewards follow a track that
repeats:

| Jump | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Reward | Common | Common | Rare | Rare | Epic |

Losing pieces fills a **comeback meter**; jumping a piece empties it by one. At
2, you get the next reward on your track, so falling behind isn't hopeless. You
can hold at most 3 Common, 2 Rare and 1 Epic — when a tier is full, a new
ability can be swapped for one you hold, or turned down.

### Abilities

| Tier | Ability | What it does |
|---|---|---|
| Common | Sidestep | Two squares sideways. This is your move. |
| Common | Retreat | A regular piece moves one square diagonally back. This is your move. |
| Common | Extra Step | A piece steps forward twice. This is your move. |
| Common | Push | Shove an enemy piece next to one of yours one square away. |
| Rare | Shield | Your piece can't be captured or targeted until your next turn. |
| Rare | Freeze | An enemy piece can't move on its next turn. |
| Rare | Swap | Trade places with the nearest enemy piece. |
| Rare | Split Move | Move a piece one square, then make your move with it or another. |
| Epic | Crown | Make one of your pieces a king instantly. |
| Epic | Revive | Put a captured piece back on your back row. |

One ability per turn, used at the start of it. Sidestep, Retreat and Extra Step
are your move for the turn; after any of the others, you still move.

A game is a draw after 40 moves each with no capture, no new king and no Revive.

## Files

Plain HTML, CSS and JavaScript — no build step for the website. Open
`index.html` to play locally (online play needs the https address above).

- `game.js` — the rules, with no reference to the page
- `bot.js` — the computer opponent, and the judge in the game review
- `review-worker.js` — runs the game review's judging in the background
- `net.js` — online play, and Global Play's matchmaking
- `main.js` — screens, board and input
- `sound.js` — sound effects, synthesized in code
- `store.js` — settings and results remembered between visits
- `platform.js` — whether it's running in the iPhone app, and haptics and Game Center there
- `ads.js` — when the app may show an ad (the website never does)
- `admob.js` — fetching and showing Google AdMob ads in the app, and the consent and tracking questions before them
- `shop.js` — the Remove Ads purchase in the app
- `vendor/peerjs.min.js` — PeerJS 1.5.5, served from here rather than a CDN
- `sw.js`, `manifest.json` — offline support and home-screen install

## iPhone app

The same files, bundled with [Capacitor](https://capacitorjs.com) into
`ios/`. Building it needs Node and Xcode.

```
npm install
npm run ios
```

That copies `index.html` and everything it links to into `www/`, syncs it
into the Xcode project and opens Xcode, where you pick a simulator or phone
and press Run. Run `npm run build` and `npx cap sync ios` after changing any
web file. `scripts/draw-icons.html` draws the app icon and launch image.

Game Center signs players in when the app opens, through a small plugin in
the Xcode project (`GameCenterPlugin.swift`, registered in
`MainViewController.swift`). Their name and picture show on the versus
screen at the start of an online game, and on their side of the board during it. It only works once the app exists
in App Store Connect with Game Center turned on; until then, and on the
website, players are shown as You and Friend (Opponent in Global Play).

### Global Play

Matchmaking needs no server of ours. Everyone looking for the same board
(for example Classic 8×8) asks the public PeerJS service for one shared
name, the waiting room. The first to ask gets it and waits; the next is told
it's taken, so they connect to whoever holds it, and the two play as host and
guest, exactly like a game made with a code. The host then gives the name
back for the next pair. Only one player waits per board at a time, so two
people looking for the same board can't miss each other. Leaving the app or
tab stops the search, and coming back to the search screen starts it again.
The waiting-room names include a version (`gp1`), to change whenever the way
players meet changes, so old and new copies of the game never meet.

### Ads and Remove Ads

The app shows a Google AdMob ad between games (not in the first three
games, then at most one every three). Remove Ads, a one-time purchase,
stops them. The website has no ads.

### Special tiles

Every few turns a tile turns up on a random empty square (`tickTiles` in
game.js), at most two at a time, each lasting about six rounds or until
it's used:

- **Teleport pads** come in linked pairs, drawn as wormhole mouths, a
  swirling light blue ring round a black middle: a piece that ends its move on one warps to
  the other, if it's free, with the Swap power-up's animation. Both pads
  then vanish.
- **Glue**, a white splat, holds the piece that lands in it through its
  owner's next turn, and is used up.

A new tile glows for a turn before it works. Only the end of a move sets one
off, so a piece in the middle of a multi-jump passes over; a piece pushed or
swapped onto one sets it off too. The tiles are part of the game state, so
the bot plans around them, online games stay in step, and the review replays
them. Copies of the game used for looking ahead never grow new tiles, since
where one turns up can't be known. They're always on in same-device and
online games; for bot games there's a switch in Settings.

### Game review

After a game against the bot or on one device, **Review Game** on the
result screen replays it. The bot judges every move the players on this
device made (`Bot.reviewTurn`: the best turn available against the turn
actually played, searched for about a second and a half each, up to seven
turns ahead), in a worker (`review-worker.js`) so the replay doesn't
stutter. A slip is measured by how much of your chance of winning it throws
away (`Bot.winChance`), so a lost piece matters in a close game and hardly
at all in one already won. At each inaccuracy, mistake or blunder the replay
slows down: your move with a red arrow, then the board goes back and the
better move plays out, power-up and all, with a green arrow (yellow for a
jump, with a ring on each piece it takes). Then it waits. In the app it
costs watching an ad; on the website it's free.

### Rerolls

Against the bot or on one device, a player can reroll the two power-ups on
offer for a different pair. Every day you play gives one free reroll, and
up to five are kept (`Store.dailyReroll`). With none left, the app offers
one for watching an ad. Online games have no rerolls.

- `admob.js` holds the ad unit IDs and `ios/App/App/Info.plist` holds the
  AdMob app ID (`GADApplicationIdentifier`). Debug builds (a Run from
  Xcode) always show Google's test ads; only App Store builds show real
  ones. `app-ads.txt` lives in the separate gaslaksen.github.io repo,
  because AdMob looks for it at the root of the developer website.
- Before the first ad, Google's consent form appears where the law
  requires it, then Apple's "Allow tracking?" question (skipped after
  Remove Ads). Players the consent form applies to get Ad Privacy Choices
  in Settings.
- Purchases go through StoreKit, in a small plugin in the Xcode project
  (`PurchasesPlugin.swift`). The product ID is
  `com.supercheckers.game.removeads`. `ios/App/Products.storekit` lets a
  Run from Xcode buy it with fake money before it exists in App Store
  Connect.

## Tests

```
node tests/run.js
```

No dependencies — they run the rules engine and the bot directly and take
about ten seconds. They cover the checkers rules, every ability, earning,
choosing and rerolling rewards, the draw rule, the state copy that online
play relies on, Global Play's matchmaking, that every power-up works the same for the bot as for you, that the three bot difficulties stay in order, saving
settings, how often ads may show, the AdMob connection, and Remove Ads.
