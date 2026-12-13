// Each unlocked profile has one durable encrypted outbox. Offline edits coalesce.
// A Firestore transaction checks its parent before replacing the cloud revision.
const sync = (() => {
  let active,
    message = "",
    pendingRemote,
    conflict = false;
  const cloud = window.headroomCloud;
  const key = (uid) => "vault:" + uid;
  const current = (s) => s && s === active && cloud.user()?.uid === s.uid;
  const serial = (s, fn) => {
    const task = s.queue.then(() => {
      if (!current(s)) throw Error("auth");
      return fn();
    });
    s.queue = task.catch(() => {});
    return task;
  };
  function status(text) {
    message = text;
    document
      .querySelectorAll("[data-sync]")
      .forEach((el) => (el.textContent = text));
  }
  function lock() {
    if (!active) return;
    active.stop?.();
    clearTimeout(active.timer);
    active = null;
    d = snapshot = undefined;
    document.body.replaceChildren();
    location.reload();
  }
  cloud?.observe((user) => {
    if (active && active.uid !== user?.uid) lock();
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && active) lock();
  });
  function check(s) {
    if (!current(s)) throw Error("auth");
  }
  function canApply() {
    return (
      !saving &&
      !dialog.open &&
      mode === "personal" &&
      [
        "Home",
        "Profile",
        "Bills",
        "Budget",
        "Insights",
        "Transactions",
        "Accounts",
      ].includes(page)
    );
  }
  async function connect(pass, source) {
    const user = cloud.user();
    if (!user?.emailVerified || active) throw Error("auth");
    const uid = user.uid;
    const local = await records.read(key(uid));
    const remote = local ? null : await cloud.fetchState(uid);
    const state = local?.state || remote;
    if (source && state) throw Error("exists");
    if (!source && !state) throw Error("emptySync");
    const salt = state?.salt || crypto.getRandomValues(new Uint8Array(16));
    const cipher = await cloud.cipher(pass, salt, uid);
    const data = state ? await cipher.open(state) : source;
    records.prepare(data.profile);
    const initial =
      state || (await cipher.seal({ profile: data.profile, log: data.log }));
    if (source && initial.payload.length > 900000) throw Error("size");
    const item = local || {
      state: initial,
      revision: 1,
      base: remote?.id || null,
    };
    if (cloud.user()?.uid !== uid) throw Error("auth");
    if (!local) await records.commit(key(uid), undefined, item, source?.guest);
    if (source?.guest) {
      localStorage.removeItem("personal");
      localStorage.removeItem("headroom-bill-alerts");
      localStorage.setItem("headroom-moved", crypto.randomUUID());
    }
    if (cloud.user()?.uid !== uid) return location.reload();
    const s = (active = {
      uid,
      cipher,
      item,
      data: { profile: data.profile, log: data.log },
      queue: Promise.resolve(),
    });
    hasPersonal = true;
    dialog.close();
    clearScan();
    feedback = null;
    planDraft = undefined;
    record = undefined;
    page = "Home";
    arg = "";
    selected = -1;
    await load();
    localStorage.space = "locked";
    history.replaceState({ n: page, mode }, "", location.pathname);
    render();
    observe(s);
  }
  function get() {
    check(active);
    return {
      revision: active.item.revision,
      data: structuredClone(active.data.profile),
    };
  }
  async function write(prior, profile) {
    const s = active;
    const next = structuredClone(records.prepare(profile));
    return serial(s, async () => {
      if (prior.revision !== s.item.revision) throw Error("stale");
      const changes = records.journal(prior.data, next);
      const log = changes.length
        ? [...s.data.log, { id: crypto.randomUUID(), at: Date.now(), changes }]
        : s.data.log;
      const data = { profile: next, log };
      const state = await s.cipher.seal(data);
      const item = { state, revision: s.item.revision + 1, base: s.item.base };
      check(s);
      await records.commit(key(s.uid), s.item, item);
      s.item = item;
      s.data = data;
      flush(s);
      return get();
    });
  }
  function failed(s, error) {
    if (!current(s)) return;
    if (error.message === "stale")
      return status("Changed in another tab · Reopen to refresh");
    if (error.message === "conflict") {
      conflict = true;
      return status("Two copies changed · Review sync");
    }
    if (error.message === "size")
      return status("Cloud size limit · Saved on device only");
    status("Saved on device · Sync paused");
    clearTimeout(s.timer);
    s.timer = setTimeout(() => observe(s), 30000);
  }
  function synced(s) {
    status("Synced");
    refreshReminders(s).catch(() => {});
  }
  async function refreshReminders(s = active) {
    if (!current(s) || conflict || s.item.base !== s.item.state.id) return;
    await cloud.reminders?.refresh(s.data.profile.bills, s.item.base);
  }
  function flush(s) {
    if (!current(s) || s.pushing || conflict) return;
    const { base, state } = s.item;
    if (state.id === base) return;
    if (!navigator.onLine) return status("Offline · Changes queued");
    status("Syncing…");
    s.pushing = state.id;
    s.recheck = false;
    cloud
      .push(s.uid, base, state)
      .then(() =>
        serial(s, async () => {
          const next = { ...s.item, base: state.id };
          await records.commit(key(s.uid), s.item, next);
          s.item = next;
          s.pushing = null;
          if (next.state.id !== state.id) flush(s);
          else if (s.recheck) observe(s);
          else synced(s);
        }),
      )
      .catch((e) => {
        s.pushing = null;
        failed(s, e);
      });
  }
  function applyRemote(s, remote) {
    return serial(s, async () => {
      if (
        s.pushing &&
        remote &&
        remote.id !== s.pushing &&
        remote.id !== s.item.base
      )
        s.recheck = true;
      if (!remote && s.item.base)
        return status("Cloud copy unavailable · Device copy retained");
      if (!remote || s.pushing || remote.id === s.item.base) {
        if (s.item.base !== s.item.state.id) flush(s);
        else if (!s.pushing && remote) synced(s);
        return;
      }
      if (remote.id === s.item.state.id) {
        const item = { ...s.item, base: remote.id };
        await records.commit(key(s.uid), s.item, item);
        s.item = item;
        return synced(s);
      }
      if (s.item.base !== s.item.state.id) throw Error("conflict");
      // A listener can deliver the previous head after a reconnect write
      // resolves. Confirm skipped or out-of-order revisions before applying.
      if (remote.parent !== s.item.base) {
        remote = await cloud.fetchState(s.uid);
        check(s);
        if (!remote) return status("Cloud copy unavailable · Device copy retained");
        if (remote.id === s.item.base) return synced(s);
      }
      // Don't replace records under an open editor or an indexed transaction route.
      if (!canApply()) {
        pendingRemote = remote;
        return status("Update ready · Open Home");
      }
      const data = await s.cipher.open(remote);
      records.prepare(data.profile);
      if (!canApply()) {
        pendingRemote = remote;
        return status("Update ready · Open Home");
      }
      const item = {
        revision: s.item.revision + 1,
        state: remote,
        base: remote.id,
      };
      check(s);
      saving = true;
      try {
        await records.commit(key(s.uid), s.item, item);
      } finally {
        saving = false;
      }
      s.item = item;
      s.data = data;
      if (!current(s)) return;
      snapshot = get();
      d = structuredClone(snapshot.data);
      pendingRemote = null;
      synced(s);
      render();
    });
  }
  function observe(s) {
    if (!current(s)) return;
    if (conflict) return status("Two copies changed · Review sync");
    clearTimeout(s.timer);
    s.stop?.();
    status(
      navigator.onLine ? "Checking for changes…" : "Offline · Saved on device",
    );
    s.stop = cloud.watch(
      s.uid,
      (remote) => {
        pendingRemote = null;
        applyRemote(s, remote).catch((e) => failed(s, e));
      },
      (e) => failed(s, e),
    );
    flush(s);
  }
  function resume() {
    if (
      active &&
      pendingRemote &&
      page === "Home" &&
      !dialog.open &&
      !conflict
    ) {
      const remote = pendingRemote;
      pendingRemote = null;
      applyRemote(active, remote).catch((e) => failed(active, e));
    }
  }
  window.addEventListener("online", () => {
    if (active) observe(active);
  });
  window.addEventListener("offline", () => {
    if (active) status("Offline · Saved on device");
  });
  window.addEventListener("storage", (e) => {
    if (e.key === "headroom-moved" && !active) location.reload();
  });
  async function review() {
    const s = active;
    if (!conflict) throw Error("stale");
    const remote = await cloud.fetchState(s.uid);
    check(s);
    const other = await s.cipher.open(remote);
    records.prepare(other.profile);
    s.review = { local: s.item.state.id, remote: remote.id };
    return other.profile;
  }
  async function resolve(keepLocal) {
    const s = active;
    if (!conflict) throw Error("stale");
    const remote = await cloud.fetchState(s.uid);
    return serial(s, async () => {
      check(s);
      const data = await s.cipher.open(remote);
      records.prepare(data.profile);
      if (remote.id !== s.review?.remote || s.item.state.id !== s.review.local)
        throw Error("stale");
      const previous = keepLocal
        ? { revision: 1, base: remote.id, state: remote }
        : s.item;
      const archive = "archive:" + s.uid + ":" + previous.state.id;
      if (!(await records.read(archive)))
        await records.commit(archive, undefined, previous);
      const item = {
        revision: s.item.revision + 1,
        state: keepLocal ? s.item.state : remote,
        base: remote.id,
      };
      check(s);
      await records.commit(key(s.uid), s.item, item);
      s.item = item;
      if (!keepLocal) s.data = data;
      conflict = false;
      pendingRemote = null;
      snapshot = get();
      d = structuredClone(snapshot.data);
      synced(s);
      observe(s);
    });
  }
  return {
    connect,
    refreshReminders,
    write,
    get,
    resume,
    lock,
    review,
    resolve,
    retry: () => observe(active),
    get active() {
      return !!active;
    },
    get message() {
      return message;
    },
    get conflict() {
      return conflict;
    },
  };
})();
