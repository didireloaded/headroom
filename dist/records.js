// The profile is the current view. Each financial change and this view commit together.
const records = (() => {
  let db;
  const id = () => crypto.randomUUID();
  function check(ok) {
    if (!ok) throw new Error("Invalid financial record");
  }
  function prepare(p) {
    check(
      typeof p.name === "string" &&
        p.accounts.length &&
        p.limits &&
        typeof p.limits === "object",
    );
    for (const [key, value] of Object.entries(blank())) {
      if (!Array.isArray(value)) continue;
      if (p[key] === undefined && !["tx", "accounts"].includes(key))
        p[key] = [];
      check(Array.isArray(p[key]));
    }
    for (const limits of Object.values(p.limits))
      check(
        Array.isArray(limits) &&
          limits.length === names.length &&
          limits.every((n) => Number.isSafeInteger(n) && n >= 0),
      );
    for (const [name, v] of p.accounts)
      check(typeof name === "string" && Number.isSafeInteger(v));
    for (const b of p.bills) {
      check(
        typeof b[0] === "string" &&
          Number.isSafeInteger(b[1]) &&
          b[1] > 0 &&
          typeof b[2] === "string",
      );
      b[4] ??= id();
    }
    const ids = new Set();
    for (const t of p.tx) {
      t.id ??= id();
      check(
        typeof t.id === "string" &&
          /^[a-z0-9-]+$/i.test(t.id) &&
          !ids.has(t.id) &&
          (!t.transfer || t.c === -2),
      );
      ids.add(t.id);
      check(
        typeof t.n === "string" &&
          Number.isInteger(t.a) &&
          p.accounts[t.a] &&
          Number.isSafeInteger(t.v) &&
          t.v !== 0 &&
          Number.isInteger(t.c) &&
          t.c >= -2 &&
          t.c < names.length &&
          (t.c === -2 || (t.c === -1 ? t.v > 0 : t.v < 0)) &&
          /^\d{4}-\d\d-\d\d$/.test(t.date) &&
          shift(t.date, 0) === t.date,
      );
    }
    for (let i = 0; i < p.tx.length; i++) {
      const t = p.tx[i];
      if (t.c !== -2) continue;
      const other = p.tx[++i];
      check(
        t.v < 0 &&
          other?.c === -2 &&
          other.a !== t.a &&
          other.v === -t.v &&
          other.date === t.date &&
          t.transfer === other.transfer,
      );
      t.transfer = other.transfer = t.transfer || id();
      check(
        typeof t.transfer === "string" &&
          /^[a-z0-9-]+$/i.test(t.transfer) &&
          !ids.has(t.transfer),
      );
      ids.add(t.transfer);
    }
    for (const b of p.bills)
      if (b[5])
        check(
          b[3] && p.tx.some((t) => t.id === b[5] && t.v === -b[1] && t.c >= 0),
        );
    return p;
  }
  function entries(p) {
    const result = new Map();
    if (!p) return result;
    p.accounts.forEach(([, v], i) => {
      if (v)
        result.set("opening:" + i, {
          lines: [
            ["asset:" + i, v],
            ["equity", -v],
          ],
        });
    });
    for (const t of p.tx) {
      const line = ["asset:" + t.a, t.v];
      if (t.transfer) {
        if (t.v < 0) result.set(t.transfer, { date: t.date, lines: [line] });
        else result.get(t.transfer).lines.push(line);
      } else
        result.set(t.id, {
          ...t,
          lines: [line, [t.c === -1 ? "income" : "expense:" + t.c, -t.v]],
        });
    }
    return result;
  }
  function journal(previous, next) {
    const before = entries(previous),
      after = entries(next),
      changes = [];
    for (const key of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(key),
        b = after.get(key);
      if (JSON.stringify(a) === JSON.stringify(b)) continue;
      if (a) {
        check(!previous.tx.some((t) => t.transfer === key));
        changes.push({
          ...a,
          key,
          reversal: true,
          lines: a.lines.map(([k, v]) => [k, -v]),
        });
      }
      if (b) changes.push({ ...b, key });
    }
    for (const { lines } of changes)
      check(lines.length === 2 && lines[0][1] === -lines[1][1]);
    return changes;
  }
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("headroom", 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("profiles");
        req.result.createObjectStore("journal");
      };
      req.onerror = req.onblocked = () =>
        reject(new Error("Storage unavailable"));
      req.onsuccess = () => {
        db = req.result;
        db.onversionchange = () => db.close();
        resolve();
      };
    });
  }
  function read(space) {
    return new Promise((resolve, reject) => {
      const req = db.transaction("profiles").objectStore("profiles").get(space);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
  }
  function write(space, prior, profile) {
    const data = structuredClone(prepare(profile));
    const changes = journal(prior?.data, data);
    const revision = (prior?.revision || 0) + 1;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["profiles", "journal"], "readwrite");
      const store = tx.objectStore("profiles");
      const req = store.get(space);
      let stale = false;
      tx.onabort = () => reject(stale ? new Error("stale") : tx.error);
      tx.oncomplete = () => resolve({ revision, data });
      req.onsuccess = () => {
        if (req.result?.revision !== prior?.revision) {
          stale = true;
          tx.abort();
          return;
        }
        store.put({ revision, data }, space);
        if (changes.length)
          tx.objectStore("journal").add({ id: id(), at: Date.now(), changes }, [
            space,
            revision,
          ]);
      };
    });
  }
  async function load(space) {
    let saved = await read(space);
    if (!saved && localStorage.getItem(space) !== null) {
      const legacy = JSON.parse(localStorage.getItem(space));
      try {
        saved = await write(space, undefined, legacy);
      } catch (error) {
        if (error.message !== "stale") throw error;
        saved = await read(space);
      }
    }
    if (saved) prepare(saved.data);
    return saved;
  }
  const personalLog = () =>
    IDBKeyRange.bound(["personal", 0], ["personal", Number.MAX_SAFE_INTEGER]);
  function historyRows() {
    return new Promise((resolve, reject) => {
      const req = db
        .transaction("journal")
        .objectStore("journal")
        .getAll(personalLog());
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  // Compare both revisions before replacing a guest profile with its encrypted copy.
  function commit(key, prior, value, guest) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(["profiles", "journal"], "readwrite");
      const store = tx.objectStore("profiles");
      let stale = false;
      function verify(name, revision) {
        const req = store.get(name);
        req.onsuccess = () => {
          if (req.result?.revision !== revision) {
            stale = true;
            tx.abort();
          }
        };
      }
      verify(key, prior?.revision);
      if (guest) {
        verify("personal", guest.revision);
        store.delete("personal");
        tx.objectStore("journal").delete(personalLog());
      }
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(stale ? Error("stale") : tx.error);
    });
  }
  function erase(uid) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("profiles", "readwrite"),
        store = tx.objectStore("profiles");
      store.delete("vault:" + uid);
      const prefix = "archive:" + uid + ":";
      store.delete(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  }
  return {
    open,
    read,
    load,
    write,
    prepare,
    commit,
    historyRows,
    journal,
    erase,
  };
})();
