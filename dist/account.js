// Signing in connects a backup account. Device profiles are never silently merged.
function accountSheet(view = "", message = "") {
  const cloud = window.headroomCloud;
  if (!cloud)
    return sheet(
      "Headroom account",
      "<p>Account services couldn’t load. Reopen Headroom when online.</p>",
    );
  const user = cloud.user();
  const status = '<p role="status" id="authStatus">' + esc(message) + "</p>";
  const button = (a, label, cl = "secondary") => btn("Cloud:" + a, label, cl);
  const email =
    '<label>Email<input type="email" name="email" required autocomplete="email" inputmode="email" maxlength="254"></label>';
  if (!user) {
    const create = view === "register",
      reset = view === "reset";
    const title = reset
      ? "Reset password"
      : create
        ? "Create account"
        : "Sign in";
    sheet(
      title,
      status +
        form(
          "cloud",
          '<input type="hidden" name="operation" value="' +
            (view || "email") +
            '">' +
            email +
            (reset
              ? ""
              : '<label>Password<input type="password" name="password" autocomplete="' +
                (create ? "new" : "current") +
                '" ' +
                (create ? "minlength=8" : "") +
                " required></label>"),
          reset ? "Send reset email" : title,
        ) +
        (reset
          ? button("email", "Back to sign in")
          : button("google", "Continue with Google") +
            pair(
              button(
                create ? "email" : "register",
                create ? "Sign in" : "Create account",
                "link",
              ),
              button("reset", "Forgot password?", "link"),
            )) +
        '<p>Sign in to access your account and keep your records backed up.</p>' +
        '<a class="legal" href="/privacy.html" target="_blank" rel="noopener">Privacy &amp; terms</a>',
    );
    return;
  }
  const label = "<p>" + esc(user.email) + "</p>";
  let content;
  if (view === "deleteAccount") {
    const password = user.providerData.some((p) => p.providerId === "password");
    content =
      "<p>Permanently delete your Headroom account and all records and backups saved to it. Copies on other devices and exported files may remain. Save an export first.</p>" +
      form(
        "cloud",
        "<input type=hidden name=operation value=deleteAccount>" +
          field(
            "Type DELETE to confirm",
            "confirm",
            "",
            "text",
            "pattern=DELETE autocomplete=off",
          ) +
          (password
            ? "<label>Account password<input type=password name=password required autocomplete=current-password></label>"
            : "<p>Confirm with Google.</p>"),
        "Permanently delete account",
      ) +
      button("home", "Cancel");
  } else if (!user.emailVerified)
    content =
      "<p>Verify your email to back up your records. You can keep using Headroom while you do.</p>" +
      button("refresh", "I’ve verified my email", "primary") +
      button("verify", "Send verification email");
  else if (["unlock", "setup", "move"].includes(view)) {
    const create = view !== "unlock";
    content =
      "<p>" +
      (create
        ? (view === "move"
            ? "Save the records on this phone to your account. "
            : "Set up your Headroom account. ") +
          "Choose a separate security password to protect your financial records. You’ll need it on a new phone. Keep it safe, because we can’t reset it."
        : "Enter your security password to open your records. Connect to the internet when using a new phone for the first time.") +
      "</p>" +
      form(
        "cloud",
        '<input type=hidden name=operation value="' +
          view +
          '">' +
          (view === "setup"
            ? field("Your name", "n", "", "text", "maxlength=60") +
              cash("Opening balance (N$)", 0)
            : "") +
          '<label>Security password<input type=password name=pass minlength=12 required autocomplete=off placeholder="At least 12 characters"></label>' +
          (create
            ? "<label>Confirm security password<input type=password name=again required autocomplete=off></label>"
            : ""),
        view === "move"
          ? "Save to my account"
          : create
            ? "Finish setup"
            : "Open my records",
      ) +
      button("home", "Cancel");
  } else if (view === "backup" || view === "restore") {
    const create = view === "backup";
    content =
      "<p>" +
      (create
        ? "Save an extra backup of your financial records without chat history. Choose a separate backup password and keep it safe. We can’t reset it."
        : "Enter your backup password to restore your records. If your account already has records, choose Open my records.") +
      "</p>" +
      form(
        "cloud",
        '<input type=hidden name="operation" value="' +
          view +
          '"><label>Backup password<input type=password name=pass minlength=12 required autocomplete=off placeholder="At least 12 characters"></label>' +
          (create
            ? "<label>Confirm security password<input type=password name=again required autocomplete=off></label>"
            : ""),
        create ? "Save backup" : "Restore on this device",
      ) +
      button("home", "Cancel");
  } else if (sync.active) {
    content =
      "<p data-sync role=status>" +
      esc(sync.message) +
      "</p>" +
      (sync.conflict
        ? "<p>Your records changed on two phones. Compare the versions and choose the one to keep. Anyone with a downloaded copy can read it.</p>" +
          btn("Export", "Download a copy", "secondary") +
          button("resolve", "Compare copies", "primary")
        : button("retry", "Check for saved changes")) +
      button("backup", "Save an extra backup") +
      button("lock", "Lock Headroom");
  } else {
    content =
      button("unlock", "Open my records", "primary") +
      (hasPersonal
        ? button("move", "Save this phone’s records")
        : "") +
      "<details class=accountOptions><summary>More options</summary>" +
      button("setup", "Start fresh") +
      (!hasPersonal ? button("restore", "Restore a backup", "link") : "") + "</details>";
  }
  sheet(
    view === "deleteAccount" ? "Delete account" : "Headroom account",
    label +
      status +
      content +
      button("logout", "Sign out", "link") +
      button("deleteAccount", "Delete account", "link") +
      "<p>Signing out locks the records saved to your account. Records saved only on this phone remain available.</p>",
  );
}
async function accountAction(op, o = {}) {
  const cloud = window.headroomCloud;
  if (!cloud) return accountSheet();
  if (
    [
      "deleteAccount",
      "register",
      "reset",
      "email",
      "backup",
      "restore",
      "home",
      "move",
      "unlock",
      "setup",
    ].includes(op) &&
    !o.operation
  )
    return accountSheet(op);
  if (op === "lock") return sync.lock();
  if (op === "retry") {
    sync.retry();
    return accountSheet();
  }
  if (dialog.dataset.busy) return;
  dialog.dataset.busy = "true";
  const owner = cloud.user();
  const status = dialog.querySelector("#authStatus");
  if (status) status.textContent = "Working…";
  dialog.querySelectorAll("button,input").forEach((el) => (el.disabled = true));
  const preventCancel = (e) => e.preventDefault();
  dialog.addEventListener("cancel", preventCancel);
  try {
    let message = "";
    if (op === "deleteAccount") {
      if (o.confirm !== "DELETE") throw Error("confirmation");
      await cloud.erase(owner, o.password, async () => {
        await records.erase(owner.uid);
        localStorage.removeItem("headroom-bill-alerts:" + owner.uid);
      });
      return location.reload();
    }
    if (op === "resolve") {
      const remote = await sync.review();
      const summary = (title, p, other) => {
        const total = sum(p.accounts, (x) => x[1]) + sum(p.tx, (x) => x.v);
        const otherTx = new Map(other.tx.map((t) => [t.id, t]));
        const changes = p.tx.filter(
          (t) => JSON.stringify(t) !== JSON.stringify(otherTx.get(t.id)),
        );
        return (
          moneyPair(title, total) +
          "<p>" +
          p.tx.length +
          " transactions · " +
          p.bills.length +
          " bills</p>" +
          changes
            .slice(0, 3)
            .map((t) => moneyPair(esc(t.n), t.v))
            .join("")
        );
      };
      return sheet(
        "Compare copies",
        "<p id=authStatus role=status>Balances and up to three differing entries per copy. Check budgets and bills separately.</p>" +
          summary("This device", d, remote) +
          summary("Cloud", remote, d) +
          "<p>Your choice replaces the other copy. The previous version stays in encrypted storage on this device.</p>" +
          btn("Cloud:accept", "Use cloud copy", "primary") +
          btn("Cloud:keep", "Use this device’s copy", "secondary") +
          btn("Cloud:home", "Cancel", "link"),
      );
    }
    if (op === "accept" || op === "keep") {
      await sync.resolve(op === "keep");
      dialog.close();
      render();
      return;
    }
    if (["setup", "unlock", "move"].includes(op)) {
      let source;
      if (op !== "unlock") {
        if (o.pass !== o.again) throw Error("mismatch");
        if (op === "move") {
          const guest = await records.load("personal");
          if (
            !guest ||
            (mode === "personal" && snapshot.revision !== guest.revision)
          )
            throw Error("stale");
          source = {
            guest,
            profile: guest.data,
            log: await records.historyRows(),
          };
        } else {
          const profile = blank();
          profile.name = o.n.trim();
          profile.accounts[0][1] = Math.round(+o.v * 100);
          source = {
            profile,
            log: [
              {
                id: crypto.randomUUID(),
                at: Date.now(),
                changes: records.journal(null, profile),
              },
            ],
          };
        }
      }
      await sync.connect(o.pass, source);
      return;
    }
    if (op === "open") {
      cloud.prepareAccount?.();
      await cloud.ready;
    }
    else if (op === "register") {
      await cloud.register(o.email.trim(), o.password);
      await cloud.verify();
      message = "Check your inbox for a verification link.";
    } else if (op === "email") await cloud.email(o.email.trim(), o.password);
    else if (op === "google") await cloud.google();
    else if (op === "logout") await cloud.logout();
    else if (op === "refresh") await cloud.refresh();
    else if (op === "verify") {
      await cloud.verify();
      message = "Verification email sent.";
    } else if (op === "reset") {
      await cloud.reset(o.email.trim());
      message = "If an account exists, look for a reset email.";
    } else if (op === "backup") {
      if (mode !== "personal" || o.pass !== o.again) throw Error("mismatch");
      const current = sync.get();
      if (current.revision !== snapshot.revision) throw Error("stale");
      await cloud.backup(owner, o.pass, current.data);
      message = "Encrypted backup saved.";
    } else if (op === "restore") {
      if (hasPersonal || localStorage.personal !== undefined)
        throw Error("stale");
      const profile = await cloud.restore(owner, o.pass);
      if (cloud.user()?.uid !== owner.uid) throw Error("auth");
      await sync.connect(o.pass, {
        profile,
        log: [
          {
            id: crypto.randomUUID(),
            at: Date.now(),
            changes: records.journal(null, profile),
          },
        ],
      });
      return;
    }
    if (["register", "refresh", "google"].includes(op) &&
        !hasPersonal && !sync.active && cloud.user()) {
      const existing = cloud.user().emailVerified
        ? await cloud.fetchState(cloud.user().uid)
        : null;
      if (!existing) {
        dialog.close();
        go("Setup");
        return;
      }
    }
    accountSheet("", message);
  } catch (error) {
    const msg =
      {
        "auth/wrong-password": "Check your account password.",
        incomplete:
          "Deletion interrupted. Some records may already be removed. Reconnect and retry deletion.",
        "auth/invalid-credential": "Check your email and password.",
        "auth/weak-password": "Choose a stronger password.",
        "auth/email-already-in-use":
          "Try signing in or resetting your password.",
        "auth/popup-blocked": "Allow pop-ups for Google sign-in.",
        "auth/popup-closed-by-user": "Google sign-in cancelled.",
        "auth/unauthorized-domain":
          "Google sign-in is unavailable here. Try signing in by email.",
        "auth/too-many-requests": "Too many attempts. Try again later.",
        exists:
          "This account already has records. Choose Open my records.",
        emptySync:
          "This account has no saved records yet. Choose Start fresh or Save this phone’s records.",
        empty: "No backup found for this account.",
        size: "This profile is too large for cloud backup. Export your records instead.",
        stale: "Records changed. Reload before continuing.",
        mismatch: "The security passwords don’t match.",
      }[error.code || error.message] ||
      (error.name === "OperationError"
        ? "Check your security password and try again."
        : "Couldn’t complete that request. Check your connection and try again.");
    if (status && cloud.user() === owner) status.textContent = msg;
    else accountSheet("", msg);
  } finally {
    dialog.removeEventListener("cancel", preventCancel);
    delete dialog.dataset.busy;
    dialog
      .querySelectorAll("button,input")
      .forEach((el) => (el.disabled = false));
  }
}
