// Test-only mock of the claude.ai artifact runtime (window.claude.use).
// Injected by harness.js with page.addInitScript. NEVER ship this in a game.
// Pages in one browser context share rooms (BroadcastChannel) and db (localStorage).
(() => {
  if (window.claude) return;
  const params = new URLSearchParams(location.search);
  const NO = (params.get('mock') || '').split(','); // e.g. ?mock=noroom,nodb
  const myPeer = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
  const myId = 'u_' + (sessionStorage.getItem('mockuid') || (() => { const v = Math.random().toString(36).slice(2, 8); sessionStorage.setItem('mockuid', v); return v; })());
  const colors = ['#e5484d', '#3e63dd', '#30a46c', '#f76b15', '#8e4ec6', '#ffc53d'];
  const myColor = colors[parseInt(myPeer.slice(0, 4), 36) % colors.length];
  const freeze = (o) => Object.freeze(o);

  function makeRoom(name) {
    const ch = new BroadcastChannel('mockroom:' + name);
    const peers = new Map(); // peer -> Peer
    let snapshot = freeze([]);
    const peerL = new Set(), topicL = new Map(), connL = new Set();
    let pending = { joined: [], left: [], updated: [] }, scheduled = false, left = false;
    const sender = (peer) => ({ peer, by: peer === myPeer ? myId : 'u_' + peer.slice(0, 6), isMe: peer === myPeer, sameTab: peer === myPeer, kind: 'viewer', guest: false });
    function flush() {
      scheduled = false;
      snapshot = freeze([...peers.values()]);
      const ch2 = freeze({ peers: snapshot, joined: freeze(pending.joined), left: freeze(pending.left), updated: freeze(pending.updated) });
      pending = { joined: [], left: [], updated: [] };
      peerL.forEach((fn) => { try { fn(ch2); } catch (e) { console.error(e); } });
    }
    function sched() { if (!scheduled) { scheduled = true; requestAnimationFrame(flush); } }
    function upsert(peer, presence) {
      const had = peers.has(peer);
      const p = freeze({ ...sender(peer), presence: freeze({ ...presence }), updatedAt: Date.now() });
      peers.set(peer, p);
      (had ? pending.updated : pending.joined).push(p); sched();
    }
    let mine = {};
    upsert(myPeer, mine);
    ch.onmessage = (ev) => {
      const m = ev.data; if (left) return;
      if (m.t === 'hello') { upsert(m.peer, m.presence); ch.postMessage({ t: 'pres', peer: myPeer, presence: mine }); }
      else if (m.t === 'pres') upsert(m.peer, m.presence);
      else if (m.t === 'bye') { const p = peers.get(m.peer); if (p) { peers.delete(m.peer); pending.left.push(p); sched(); } }
      else if (m.t === 'msg') { const set = topicL.get(m.topic); if (set) set.forEach((fn) => fn(freeze({ ...sender(m.peer), topic: m.topic, data: m.data }))); }
    };
    ch.postMessage({ t: 'hello', peer: myPeer, presence: mine });
    addEventListener('beforeunload', () => ch.postMessage({ t: 'bye', peer: myPeer }));
    const api = {
      name,
      presence(patch) {
        for (const k in patch) { if (patch[k] === null) delete mine[k]; else mine[k] = patch[k]; }
        if (JSON.stringify(mine).length > 4096) return Promise.reject({ code: 'invalid_argument', message: 'presence over 4 KiB' });
        mine = { ...mine }; upsert(myPeer, mine); ch.postMessage({ t: 'pres', peer: myPeer, presence: mine });
        return Promise.resolve();
      },
      emit(topic, data) {
        if (JSON.stringify(data ?? null).length > 4096) return Promise.reject({ code: 'invalid_argument', message: 'data over 4 KiB' });
        const allowed = (window.__MOCK_TOPICS__ || null);
        if (allowed && !allowed.includes(topic)) { console.error('[mock] topic not declared: ' + topic); return Promise.reject({ code: 'not_permitted', message: 'undeclared topic ' + topic }); }
        ch.postMessage({ t: 'msg', peer: myPeer, topic, data });
        const set = topicL.get(topic); if (set) set.forEach((fn) => fn(freeze({ ...sender(myPeer), topic, data })));
        return Promise.resolve();
      },
      on(topic, fn) { if (!topicL.has(topic)) topicL.set(topic, new Set()); const f = (m) => fn(m); topicL.get(topic).add(f); return () => topicL.get(topic).delete(f); },
      peers: () => snapshot,
      onPeers(fn) { peerL.add(fn); queueMicrotask(() => fn(freeze({ peers: snapshot, joined: snapshot, left: freeze([]), updated: freeze([]) }))); return () => peerL.delete(fn); },
      connected: () => true,
      onConnection(fn) { connL.add(fn); queueMicrotask(() => fn(true)); return () => connL.delete(fn); },
      leave() { left = true; ch.postMessage({ t: 'bye', peer: myPeer }); ch.close(); return Promise.resolve(); },
    };
    return api;
  }

  let lobby = null; const named = new Map();
  function room() {
    if (lobby) return lobby;
    lobby = makeRoom('lobby');
    lobby.join = (n) => { if (!/^[a-z0-9][a-z0-9_.-]{0,47}$/.test(n)) return Promise.reject({ code: 'invalid_argument', message: 'bad room name' }); if (!named.has(n)) named.set(n, makeRoom('n:' + n)); return Promise.resolve(named.get(n)); };
    lobby.sendToClaudeSession = () => Promise.reject({ code: 'claude_unavailable', message: 'mock' });
    lobby.canSendToClaudeSession = () => Promise.resolve('off');
    return lobby;
  }

  // ---- db: localStorage-backed, shared by pages in the same context ----
  const KEY = 'mockdb:';
  const dbch = new BroadcastChannel('mockdb');
  const subs = new Set();
  const segs = (p) => p.split('/').filter(Boolean);
  const snapDoc = (path) => { const raw = localStorage.getItem(KEY + path); const v = raw ? JSON.parse(raw) : undefined; return freeze({ id: segs(path).pop(), ref: { path }, exists: v !== undefined, data: () => (v === undefined ? undefined : freeze(v)), metadata: freeze({ fromCache: false }) }); };
  function listColl(path, q) {
    const n = segs(path).length; const out = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!k.startsWith(KEY)) continue; const p = k.slice(KEY.length); if (p.startsWith(path + '/') && segs(p).length === n + 1) out.push(snapDoc(p)); }
    let docs = out;
    for (const w of q.where) docs = docs.filter((d) => { const v = d.data()[w[0]]; switch (w[1]) { case '==': return v === w[2]; case '!=': return v !== w[2]; case '<': return v < w[2]; case '<=': return v <= w[2]; case '>': return v > w[2]; case '>=': return v >= w[2]; case 'in': return w[2].includes(v); default: return true; } });
    if (q.order) docs.sort((a, b) => { const x = a.data()[q.order[0]], y = b.data()[q.order[0]]; return (x > y ? 1 : x < y ? -1 : 0) * (q.order[1] === 'desc' ? -1 : 1); });
    if (q.lim) docs = docs.slice(0, q.lim);
    return freeze({ docs: freeze(docs), empty: docs.length === 0, size: docs.length, metadata: freeze({ fromCache: false }), docChanges: () => [] });
  }
  const notify = () => subs.forEach((s) => s());
  dbch.onmessage = notify;
  const write = () => { setTimeout(notify, 0); dbch.postMessage(1); };
  function docRef(path) {
    if (segs(path).length % 2) throw new Error('[mock db] doc path needs an even number of segments: ' + path);
    return {
      path, id: segs(path).pop(),
      get: async () => snapDoc(path),
      set: async (v, opt) => { const cur = opt && opt.merge ? (snapDoc(path).data() || {}) : {}; localStorage.setItem(KEY + path, JSON.stringify({ ...cur, ...v })); write(); },
      update: async (v) => { const cur = snapDoc(path).data(); if (!cur) throw { code: 'not_found' }; localStorage.setItem(KEY + path, JSON.stringify({ ...cur, ...v })); write(); },
      delete: async () => { localStorage.removeItem(KEY + path); write(); },
      onSnapshot(fn) { const s = () => fn(snapDoc(path)); subs.add(s); setTimeout(s, 30); return () => subs.delete(s); },
    };
  }
  function collRef(path, q = { where: [], order: null, lim: 0 }) {
    if (segs(path).length % 2 === 0) throw new Error('[mock db] collection path needs an odd number of segments: ' + path);
    return {
      path,
      doc: (id) => docRef(path + '/' + (id || Math.random().toString(36).slice(2, 12))),
      add: async (v) => { const r = docRef(path + '/' + Math.random().toString(36).slice(2, 12)); await r.set(v); return r; },
      where: (f, op, v) => collRef(path, { ...q, where: [...q.where, [f, op, v]] }),
      orderBy: (f, dir = 'asc') => collRef(path, { ...q, order: [f, dir] }),
      limit: (n) => collRef(path, { ...q, lim: n }),
      get: async () => listColl(path, q),
      onSnapshot(fn) { const s = () => fn(listColl(path, q)); subs.add(s); setTimeout(s, 30); return () => subs.delete(s); },
    };
  }
  const db = { doc: docRef, collection: collRef };

  const user = {
    id: async () => myId,
    me: async () => ({ id: myId, name: 'Tester ' + myId.slice(2, 5), color: myColor }),
    isOwner: async () => true, canEdit: async () => true, can: async () => true,
    profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { id: i, name: 'Player ' + String(i).slice(2, 5), color: myColor }])),
    search: async () => [],
  };

  const impl = { room, db: () => db, user: () => user };
  window.claude = Object.freeze({
    use: (name) => new Promise((res) => setTimeout(() => res(NO.includes('no' + name) || !impl[name] ? null : impl[name]()), 80)),
  });
})();
