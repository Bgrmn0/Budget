// Keeps this device's budget and your Firebase copy the same.
(() => {
  const LISTS = ["entries", "bills", "accounts"];
  const sorted = v => Array.isArray(v) ? v.map(sorted)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
  // Same data in a different order counts as the same
  function canon(d) {
    if (!d) return "";
    const c = { del: d.del || {}, budgets: d.budgets, budgetsU: d.budgetsU || 0, cats: {} };
    LISTS.forEach(k => c[k] = [...(d[k] || [])].sort((a, b) => a.id.localeCompare(b.id)));
    Object.keys(d.cats).forEach(t => c.cats[t] = [...d.cats[t]].sort());
    return JSON.stringify(sorted(c));
  }
  // Combines two copies: the newest change to each item wins, and deletions stick
  function merge(a, b) {
    const del = { ...(a.del || {}) };
    Object.entries(b.del || {}).forEach(([id, t]) => del[id] = Math.max(t, del[id] || 0));
    const out = { del, cats: {} };
    LISTS.forEach(k => {
      const items = new Map();
      [...(a[k] || []), ...(b[k] || [])].forEach(x => {
        const o = items.get(x.id);
        if (!o) return items.set(x.id, x);
        const [win, lose] = (x.u || 0) > (o.u || 0) ? [x, o] : [o, x];
        if (k !== "accounts") return items.set(x.id, win);
        const days = new Map([...lose.history, ...win.history].map(h => [h.date, h]));
        items.set(x.id, { ...win, history: [...days.values()].sort((p, q) => p.date.localeCompare(q.date)) });
      });
      out[k] = [...items.values()].filter(x => !(x.id in del) || (x.u || 0) > del[x.id]);
    });
    const au = a.budgetsU || 0, bu = b.budgetsU || 0;
    out.budgets = au > bu ? a.budgets : bu > au ? b.budgets : { ...b.budgets, ...a.budgets };
    out.budgetsU = Math.max(au, bu);
    Object.keys({ ...a.cats, ...b.cats }).forEach(t => out.cats[t] = [...new Set([...(a.cats[t] || []), ...(b.cats[t] || [])])]);
    return out;
  }

  const sync = window.sync = { configured: !!window.FIREBASE_CONFIG, user: null, status: "Starting…", merge, canon };
  let fb, db, auth, ref, stop, timer;
  const say = text => { sync.status = text; window.onSyncChange(); };

  async function start() {
    if (!sync.configured) return say("Not set up yet.");
    const base = "https://www.gstatic.com/firebasejs/13.5.1/";
    try {
      const [app, a, f] = await Promise.all(["app", "auth", "firestore"].map(n => import(base + "firebase-" + n + ".js")));
      fb = { ...a, ...f };
      const instance = app.initializeApp(window.FIREBASE_CONFIG);
      auth = a.getAuth(instance);
      db = f.getFirestore(instance);
    } catch (e) {
      say("Offline. Your entries are saved on this device.");
      return addEventListener("online", start, { once: true });
    }
    fb.onAuthStateChanged(auth, user => {
      sync.user = user;
      if (stop) stop();
      stop = null;
      if (!user) return say("Signed out. Entries stay on this device only.");
      ref = fb.doc(db, "users", user.uid);
      say("Syncing…");
      stop = fb.onSnapshot(ref, snap => {
        if (snap.metadata.hasPendingWrites) return;
        if (!snap.exists()) return snap.metadata.fromCache ? null : sync.push();
        const remote = JSON.parse(snap.data().json);
        const merged = merge(window.getBudget(), remote);
        window.setBudget(merged);
        if (canon(merged) !== canon(remote)) sync.push();
        else if (!snap.metadata.fromCache) say("Synced ✓");
      }, () => say("Sync failed. Check your Firestore rules."));
    });
  }

  sync.push = () => {
    if (!sync.user) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const merged = await fb.runTransaction(db, async tx => {
          const snap = await tx.get(ref);
          const remote = snap.exists() ? JSON.parse(snap.data().json) : null;
          const out = remote ? merge(window.getBudget(), remote) : window.getBudget();
          if (canon(out) !== canon(remote)) tx.set(ref, { json: JSON.stringify(out), updated: Date.now() });
          return out;
        });
        window.setBudget(merge(window.getBudget(), merged));
        say("Synced ✓");
      } catch (e) {
        say(e.code === "permission-denied" ? "Sync failed. Check your Firestore rules." : "Waiting to sync. Saved on this device.");
      }
    }, 300);
  };
  sync.signIn = async (email, password) => {
    if (!fb) return say("Still connecting. Try again in a moment.");
    say("Signing in…");
    try { await fb.signInWithEmailAndPassword(auth, email, password); }
    catch (e) { say("Sign-in failed. Check your email, password and connection."); }
  };
  sync.signOut = () => fb.signOut(auth);
  addEventListener("online", () => sync.push());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync.push(); });
  start();
})();
