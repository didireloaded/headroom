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
        "<p>Sign in for encrypted backups. Your tracker stays on this device when you sign out.</p>",
    );
    return;
  }
  const label = "<p>" + esc(user.email) + "</p>";
  let content;
  if (!user.emailVerified)
    content =
      "<p>Verify your email to use cloud backups.</p>" +
      button("refresh", "I’ve verified my email", "primary") +
      button("verify", "Send verification email");
  else if (view === "backup" || view === "restore") {
    const create = view === "backup";
    content =
      "<p>" +
      (create
        ? "Save a new encrypted copy of this device’s personal tracker without chat history. Keep this separate passphrase safe. A password reset can’t recover it."
        : "Open the latest encrypted backup on this device. Use the passphrase you chose when backing up.") +
      "</p>" +
      form(
        "cloud",
        '<input type=hidden name="operation" value="' +
          view +
          '"><label>Backup passphrase<input type=password name=pass minlength=12 required autocomplete=off placeholder="At least 12 characters"></label>' +
          (create
            ? "<label>Confirm passphrase<input type=password name=again required autocomplete=off></label>"
            : ""),
        create ? "Encrypt and back up" : "Restore on this device",
      ) +
      button("home", "Cancel");
  } else
    content =
      mode === "personal"
        ? "<p>Your tracker stays on this device. Save an encrypted copy to Firestore whenever you want a backup.</p>" +
          button("backup", "Back up personal tracker", "primary")
        : hasPersonal
          ? "<p>Switch to your personal tracker to back up your records. Demo records stay separate.</p>"
          : button("restore", "Restore latest backup", "primary") +
            button("setup", "Start a new tracker");
  sheet(
    "Headroom account",
    label +
      status +
      content +
      button("logout", "Sign out", "link") +
      "<p>Signing out leaves local records on this device.</p>",
  );
}
async function accountAction(op, o = {}) {
  const cloud = window.headroomCloud;
  if (!cloud) return accountSheet();
  if (
    ["register", "reset", "email", "backup", "restore", "home"].includes(op) &&
    !o.operation
  )
    return accountSheet(op);
  if (op === "setup") {
    dialog.close();
    return go("Setup");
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
    if (op === "open") await cloud.ready;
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
      const current = await records.read("personal");
      if (current.revision !== snapshot.revision) throw Error("stale");
      await cloud.backup(owner, o.pass, current.data);
      message = "Encrypted backup saved.";
    } else if (op === "restore") {
      if (hasPersonal || localStorage.personal !== undefined)
        throw Error("stale");
      const profile = await cloud.restore(owner, o.pass);
      if (cloud.user()?.uid !== owner.uid) throw Error("auth");
      await records.write("personal", undefined, profile);
      hasPersonal = true;
      await load("personal");
      localStorage.space = "personal";
      dialog.close();
      page = "Home";
      arg = "";
      history.replaceState({ n: page, mode }, "", location.pathname);
      render();
      return;
    }
    accountSheet("", message);
  } catch (error) {
    const msg =
      {
        "auth/invalid-credential": "Check your email and password.",
        "auth/weak-password": "Choose a stronger password.",
        "auth/email-already-in-use":
          "Try signing in or resetting your password.",
        "auth/popup-blocked": "Allow pop-ups for Google sign-in.",
        "auth/popup-closed-by-user": "Google sign-in cancelled.",
        "auth/unauthorized-domain":
          "Google sign-in isn’t enabled for this domain.",
        "auth/too-many-requests": "Too many attempts. Try again later.",
        empty: "No backup found for this account.",
        size: "This profile is too large for cloud backup. Export your records instead.",
        stale: "Records changed. Reload before continuing.",
        mismatch: "The passphrases don’t match.",
      }[error.code || error.message] ||
      (error.name === "OperationError"
        ? "Check your backup passphrase. Nothing was restored."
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
