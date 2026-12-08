// Online play: connects two browsers directly with WebRTC, using PeerJS's free
// public service only to introduce them. Nothing about the game goes through a
// server of ours — there isn't one.
//
// The player who creates the game is the host: they own the real game state,
// apply every move, and send the result to the guest. The guest sends what it
// wants to do and draws whatever comes back, so the two devices can't disagree.
//
// Global Play pairs strangers the same way, with no server of ours either.
// Everyone looking for the same board asks the public service for one shared
// name, the waiting room. The first to ask gets it and waits there; the next
// one is told it's taken, so they knock instead, and the two become host and
// guest. The host then gives the name back, ready for the next pair. Only one
// player can wait at a time, so two people looking for the same board can
// never miss each other: anyone turned away just knocks again a moment later.

// Peer: PeerJS's class (or a stand-in for the tests). wait(ms) and random()
// are a timer and a dice roll, and the two timeouts how long to wait on
// someone in the middle of meeting; the tests change those too.
function createNet({
  Peer: PeerClass = null,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random = Math.random,
  welcomeTimeout = 8000, // knocking: how long to wait to be let in
  okTimeout = 5000, // waiting: how long a knock has to say yes
} = {}) {
  // PeerJS loads before this file, but look it up only when it's needed.
  const newPeer = (id) => new (PeerClass || globalThis.Peer)(id, { debug: 0 });

  // No 0/O or 1/I — they're too easy to misread when someone reads a code aloud.
  const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const CODE_LENGTH = 4;
  // The public service is shared with everyone, so ids need a prefix of our own.
  const PREFIX = 'superch-';
  const CONNECT_TIMEOUT = 20000;
  // Global Play's waiting rooms, one per kind of board. The version changes
  // whenever the way two players meet does, so old copies of the game never
  // meet new ones.
  const ROOM_PREFIX = PREFIX + 'gp1-';

  let peer = null;
  let conn = null;
  let handlers = {};
  let search = 0; // bumped to stop a Global Play search

  // One code is spoken for and never handed out: see SECRET_CODE in main.js.
  const RESERVED = ['RNDY'];

  const randomCode = () => {
    let code;
    do {
      code = Array.from({ length: CODE_LENGTH }, () =>
        CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]
      ).join('');
    } while (RESERVED.includes(code));
    return code;
  };

  const normalizeCode = (code) => (code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

  const isConnected = () => !!conn && conn.open;

  function send(message) {
    if (isConnected()) conn.send(message);
  }

  function attach(connection) {
    conn = connection;
    const dropped = () => handlers.closed && handlers.closed();
    conn.on('data', (message) => {
      // The other side closing its tab is the quickest way to find out.
      if (message && message.type === 'bye') {
        dropped();
        return;
      }
      handlers.message && handlers.message(message);
    });
    conn.on('close', dropped);
    conn.on('error', dropped);
    // A browser that vanishes without saying goodbye shows up here instead.
    const watchIce = () => {
      const pc = conn.peerConnection;
      if (!pc) return;
      pc.addEventListener('iceconnectionstatechange', () => {
        if (['failed', 'disconnected', 'closed'].includes(pc.iceConnectionState)) dropped();
      });
    };
    if (conn.open) {
      handlers.open && handlers.open();
      watchIce();
    } else {
      conn.on('open', () => {
        handlers.open && handlers.open();
        watchIce();
      });
    }
  }

  // Creates a game and returns its code. The guest joins with that code.
  function host(events) {
    return new Promise((resolve, reject) => {
      handlers = events;
      const code = randomCode();
      peer = newPeer(PREFIX + code);
      const timer = setTimeout(() => reject(new Error('timeout')), CONNECT_TIMEOUT);

      peer.on('open', () => {
        clearTimeout(timer);
        resolve(code);
      });
      peer.on('connection', (connection) => {
        // One game per code: anyone arriving later is turned away.
        if (isConnected()) {
          refuse(connection);
          return;
        }
        attach(connection);
      });
      peer.on('error', (err) => {
        clearTimeout(timer);
        // That code is already taken — try again with a different one.
        if (err.type === 'unavailable-id') {
          peer.destroy();
          host(events).then(resolve, reject);
          return;
        }
        if (isConnected()) handlers.closed && handlers.closed();
        else reject(err);
      });
    });
  }

  // Joins the game with the given code.
  function join(rawCode, events) {
    return new Promise((resolve, reject) => {
      handlers = events;
      const code = normalizeCode(rawCode);
      if (code.length !== CODE_LENGTH) {
        reject(new Error('bad-code'));
        return;
      }
      peer = newPeer(null);
      const timer = setTimeout(() => reject(new Error('timeout')), CONNECT_TIMEOUT);

      peer.on('open', () => {
        const connection = peer.connect(PREFIX + code, { reliable: true });
        connection.on('open', () => {
          clearTimeout(timer);
          attach(connection);
          resolve(code);
        });
      });
      peer.on('error', (err) => {
        clearTimeout(timer);
        // No game with that code (nobody is listening on that id).
        if (err.type === 'peer-unavailable') {
          reject(new Error('no-game'));
          return;
        }
        if (isConnected()) handlers.closed && handlers.closed();
        else reject(err);
      });
    });
  }

  // Turns someone away from a game that already has two players.
  function refuse(connection) {
    const say = () => {
      connection.send({ type: 'full' });
      setTimeout(() => connection.close(), 200);
    };
    if (connection.open) say();
    else connection.on('open', say);
  }

  // Global Play: finds someone else looking for the same `room` (like
  // 'classic-8'). Resolves with { asHost } once the two are connected, and
  // only then calls eventsFor(asHost) for the handlers, since nobody knows
  // which side they'll be until they meet. Keeps looking until it finds
  // someone or disconnect() stops it; rejects only if the public service
  // can't be reached.
  function findMatch(room, eventsFor) {
    const mine = ++search;
    const name = ROOM_PREFIX + room;
    const live = () => mine === search;

    return new Promise((resolve, reject) => {
      const met = (connection, asHost) => {
        handlers = eventsFor(asHost);
        attach(connection);
        resolve({ asHost });
      };
      const fail = (err) => {
        if (!live()) return;
        search++;
        if (peer) peer.destroy();
        peer = null;
        reject(err);
      };
      // Turned away, or the room changed hands: a short, uneven pause, so
      // two people knocking at once don't keep colliding.
      const again = async () => {
        await wait(500 + random() * 1000);
        if (live()) claim();
      };

      // Ask for the room. Getting it means waiting there for a knock.
      function claim() {
        const waiting = (peer = newPeer(name));
        let knock = null; // the one being let in, if any

        waiting.on('connection', (connection) => {
          if (!live() || knock || isConnected()) {
            refuse(connection);
            return;
          }
          knock = connection;
          let timer = null;
          // They went quiet or left before saying yes: wait for the next one.
          const giveUp = () => {
            if (knock !== connection) return;
            knock = null;
            clearTimeout(timer);
            connection.close();
          };
          const onData = (message) => {
            if (knock !== connection || !live() || !message || message.type !== 'ok') return;
            knock = null;
            clearTimeout(timer);
            connection.off('data', onData);
            waiting.disconnect(); // give the room back; this game carries on
            met(connection, true);
          };
          connection.on('data', onData);
          connection.on('close', giveUp);
          connection.on('error', giveUp);
          const welcome = () => {
            if (knock !== connection) return;
            connection.send({ type: 'welcome' });
            timer = setTimeout(giveUp, okTimeout);
          };
          if (connection.open) welcome();
          else connection.on('open', welcome);
        });

        waiting.on('error', (err) => {
          if (!live() || isConnected()) return;
          if (err.type === 'unavailable-id') {
            // Someone's already waiting there: go and knock.
            waiting.destroy();
            if (peer === waiting) peer = null;
            knockOn();
            return;
          }
          fail(err);
        });
      }

      // Knock on the room, hoping whoever waits there lets us in.
      function knockOn() {
        const me = (peer = newPeer(null));
        let done = false;
        const timer = setTimeout(() => turnedAway(), welcomeTimeout);
        function turnedAway() {
          if (done) return;
          done = true;
          clearTimeout(timer);
          me.destroy();
          if (peer === me) peer = null;
          if (live()) again();
        }

        me.on('open', () => {
          if (!live() || done) return;
          const connection = me.connect(name, { reliable: true });
          const onData = (message) => {
            if (done || !live() || !message) return;
            if (message.type === 'welcome') {
              done = true;
              clearTimeout(timer);
              connection.off('data', onData);
              connection.send({ type: 'ok' });
              met(connection, false);
            } else if (message.type === 'full') {
              turnedAway();
            }
          };
          connection.on('data', onData);
          connection.on('close', turnedAway);
          connection.on('error', turnedAway);
        });

        me.on('error', (err) => {
          if (done || !live()) return;
          // Whoever was waiting has just left, or nobody was after all.
          if (err.type === 'peer-unavailable') turnedAway();
          else fail(err);
        });
      }

      claim();
    });
  }

  // Tell the other side we're going, before the tab closes.
  function sayGoodbye() {
    if (isConnected()) conn.send({ type: 'bye' });
  }

  function disconnect() {
    search++; // stops any search
    handlers = {};
    if (conn) conn.close();
    if (peer) peer.destroy();
    conn = null;
    peer = null;
  }

  return {
    host, join, findMatch, send, sayGoodbye, disconnect, isConnected,
    normalizeCode, randomCode, CODE_LENGTH, RESERVED,
  };
}

const Net = createNet();

if (typeof module !== 'undefined') module.exports = { Net, createNet };
