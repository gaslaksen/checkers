// Global Play: strangers looking for the same board find each other through
// one shared waiting room, however many arrive at once, and nobody is left
// waiting in the wrong place.

const assert = require('assert');
const path = require('path');

const { createNet } = require(path.join(__dirname, '..', 'net.js'));

const later = (fn) => setImmediate(fn);
const settle = async (rounds = 400) => {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
};

// Just enough of an event emitter: on, off, and emit.
class Emitter {
  constructor() {
    this.listeners = {};
  }
  on(event, fn) {
    (this.listeners[event] ||= []).push(fn);
    return this;
  }
  off(event, fn) {
    this.listeners[event] = (this.listeners[event] || []).filter((f) => f !== fn);
    return this;
  }
  emit(event, ...args) {
    (this.listeners[event] || []).slice().forEach((fn) => fn(...args));
  }
}

// A pretend PeerJS service: it hands out names (one owner each, like the
// real one), introduces peers, and lets connections pass messages.
function fakeService({ down = false } = {}) {
  const owners = new Map(); // name -> peer
  let anonymous = 0;

  class Connection extends Emitter {
    constructor() {
      super();
      this.open = false;
      this.other = null;
      this.closed = false;
    }
    send(message) {
      if (!this.open || this.closed) return;
      const copy = JSON.parse(JSON.stringify(message));
      later(() => { if (!this.other.closed) this.other.emit('data', copy); });
    }
    close() {
      if (this.closed) return;
      this.closed = true;
      this.open = false;
      later(() => this.emit('close'));
      if (this.other && !this.other.closed) this.other.close();
    }
  }

  class Peer extends Emitter {
    constructor(name) {
      super();
      this.connections = [];
      this.destroyed = false;
      later(() => {
        if (this.destroyed) return;
        if (down) return this.emit('error', { type: 'network' });
        const id = name || `anon-${++anonymous}`;
        if (owners.has(id)) return this.emit('error', { type: 'unavailable-id' });
        this.id = id;
        owners.set(id, this);
        this.emit('open', id);
      });
    }
    connect(name) {
      const mine = new Connection();
      this.connections.push(mine);
      later(() => {
        const target = owners.get(name);
        if (!target || target.destroyed) {
          this.emit('error', { type: 'peer-unavailable' });
          return;
        }
        const theirs = new Connection();
        mine.other = theirs;
        theirs.other = mine;
        target.connections.push(theirs);
        target.emit('connection', theirs);
        later(() => {
          if (mine.closed || theirs.closed) return;
          mine.open = theirs.open = true;
          theirs.emit('open');
          mine.emit('open');
        });
      });
      return mine;
    }
    // Gives the name back; connections already made carry on.
    disconnect() {
      if (owners.get(this.id) === this) owners.delete(this.id);
    }
    destroy() {
      this.destroyed = true;
      this.disconnect();
      this.connections.forEach((c) => c.close());
    }
  }

  return { Peer, owners };
}

// One player's device: its own connection module, and what happened to it.
function player(service, options = {}) {
  const net = createNet({
    Peer: service.Peer,
    wait: () => new Promise((resolve) => setImmediate(resolve)),
    random: () => 0.5,
    welcomeTimeout: 50,
    okTimeout: 50,
    ...options,
  });
  const seen = { messages: [], closed: 0, asHost: null, error: null };
  const events = () => ({
    open() {},
    message: (m) => seen.messages.push(m),
    closed: () => { seen.closed++; },
  });
  return {
    net,
    seen,
    look(room) {
      net.findMatch(room, events).then(
        ({ asHost }) => { seen.asHost = asHost; },
        (e) => { seen.error = e; },
      );
    },
    met: () => seen.asHost !== null,
  };
}

const rooms = (service) => [...service.owners.keys()].filter((id) => id.includes('-gp1-'));

module.exports = {
  async 'two players looking for the same board meet, one on each side'() {
    const service = fakeService();
    const a = player(service);
    const b = player(service);
    a.look('classic-8');
    await settle(20);
    b.look('classic-8');
    await settle();
    assert(a.met() && b.met(), 'both matched');
    assert.notStrictEqual(a.seen.asHost, b.seen.asHost, 'one host, one guest');
    assert.deepStrictEqual(rooms(service), [], 'the waiting room is free again');

    const host = a.seen.asHost ? a : b;
    const guest = host === a ? b : a;
    host.net.send({ type: 'start', state: 1 });
    guest.net.send({ type: 'intent', kind: 'move' });
    await settle(10);
    assert.deepStrictEqual(guest.seen.messages, [{ type: 'start', state: 1 }]);
    assert.deepStrictEqual(host.seen.messages, [{ type: 'intent', kind: 'move' }]);
  },

  async 'different boards never meet'() {
    const service = fakeService();
    const a = player(service);
    const b = player(service);
    a.look('classic-8');
    b.look('random-10');
    await settle();
    assert(!a.met() && !b.met());
    assert.strictEqual(rooms(service).length, 2, 'each waits in its own room');
    a.net.disconnect();
    b.net.disconnect();
  },

  async 'everyone arriving at once is paired up'() {
    const service = fakeService();
    const players = Array.from({ length: 8 }, () => player(service));
    players.forEach((p) => p.look('classic-8'));
    await settle(3000);
    assert(players.every((p) => p.met()), `${players.filter((p) => p.met()).length} of 8 matched`);
    assert.strictEqual(players.filter((p) => p.seen.asHost).length, 4, 'four hosts, four guests');
    assert.deepStrictEqual(rooms(service), []);
  },

  async 'an odd one out waits, and meets the next to arrive'() {
    const service = fakeService();
    const [a, b, c] = [player(service), player(service), player(service)];
    [a, b, c].forEach((p) => p.look('classic-10'));
    await settle(2000);
    const waiting = [a, b, c].filter((p) => !p.met());
    assert.strictEqual(waiting.length, 1);
    assert.strictEqual(rooms(service).length, 1, 'the odd one out holds the room');

    const d = player(service);
    d.look('classic-10');
    await settle();
    assert(waiting[0].met() && d.met());
  },

  async 'stopping a search gives the room back'() {
    const service = fakeService();
    const a = player(service);
    a.look('classic-8');
    await settle(20);
    assert.strictEqual(rooms(service).length, 1);
    a.net.disconnect();
    await settle(20);
    assert.deepStrictEqual(rooms(service), []);

    const b = player(service);
    const c = player(service);
    b.look('classic-8');
    c.look('classic-8');
    await settle();
    assert(b.met() && c.met(), 'later players still meet');
    assert(!a.met(), 'the one who stopped never joins a game');
  },

  async 'someone who knocks and goes quiet does not block the room'() {
    const service = fakeService();
    const a = player(service);
    a.look('classic-8');
    await settle(20);
    // Knocks on the room but never answers the welcome.
    const silent = new service.Peer(null);
    await settle(5);
    silent.connect(rooms(service)[0]);
    await settle(20);

    const b = player(service);
    b.look('classic-8');
    await new Promise((resolve) => setTimeout(resolve, 120)); // past the waiting timeouts
    await settle();
    assert(a.met() && b.met(), 'the next real player still gets in');
  },

  async 'a player can only be in one game at a time'() {
    const service = fakeService();
    const [a, b, c] = [player(service), player(service), player(service)];
    a.look('classic-8');
    await settle(20);
    b.look('classic-8');
    c.look('classic-8');
    await settle(2000);
    const hosts = [a, b, c].filter((p) => p.seen.asHost === true);
    assert(hosts.length <= 1, 'one host at most');
    // Whoever's paired is connected to exactly one other player.
    for (const p of [a, b, c].filter((p) => p.met())) assert(p.net.isConnected());
    [a, b, c].forEach((p) => p.net.disconnect());
  },

  async 'no connection to the service: the search says so'() {
    const service = fakeService({ down: true });
    const a = player(service);
    a.look('classic-8');
    await settle(20);
    assert(a.seen.error, 'rejected');
    assert(!a.met());
  },
};
