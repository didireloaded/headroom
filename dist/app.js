const $ = (q) => document.querySelector(q),
  main = $("main"),
  nav = $("nav"),
  dialog = $("dialog");
const names = [
    "Housing",
    "Food & Drink",
    "Groceries",
    "Shopping",
    "Transport",
    "Entertainment",
  ],
  colors = ["#369cf5", "#ff6863", "#20b68b", "#f8ac35", "#9279f8", "#f480b1"],
  symbols = ["House", "Coffee", "ShoppingCart", "ShoppingBag", "Car", "Music"];
const tabs = ["Home", "Insights", "New", "Budget", "Profile"],
  tabIcons = ["House", "ChartNoAxesCombined", "Plus", "ChartPie", "UserRound"];
const pad = (n) => String(n).padStart(2, "0"),
  iso = (d) =>
    d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()),
  shift = (s, n) => {
    let d = new Date(s + "T12:00");
    d.setDate(d.getDate() + n);
    return iso(d);
  };
const blank = () => ({
  accounts: [["Main account", 0, "Bank account"]],
  tx: [],
  limits: {},
  goals: [],
  bills: [],
  projects: [],
  debts: [],
  subscriptions: [],
  receivables: [],
  history: [],
  name: "My profile",
});
let mode = "welcome",
  d,
  now,
  month,
  account = -1,
  hidden = localStorage.hideBalance === "1",
  period = "M",
  page = "Welcome",
  arg = "",
  selected = -1,
  snapshot,
  hasPersonal = false,
  saving = false;
async function load() {
  const current = sync.active ? sync.get() : await records.load("personal");
  if (!current) throw new Error("Missing profile");
  snapshot = current;
  mode = "personal";
  d = structuredClone(current.data);
  now = iso(new Date());
  month = now.slice(0, 7);
  account = -1;
}
async function save() {
  if (saving || mode !== "personal" || !snapshot) return false;
  saving = true;
  try {
    snapshot =
      mode === "personal" && sync.active
        ? await sync.write(snapshot, d)
        : await records.write(mode, snapshot, d);
    return true;
  } catch (error) {
    if (snapshot) d = structuredClone(snapshot.data);
    if (error?.message === "stale") {
      alert(
        "Another tab changed your records. Your change was not saved. Reload to review the latest records and try again.",
      );
    } else alert("Couldn’t save. Check your device storage and try again.");
    return false;
  } finally {
    saving = false;
  }
}
function recovery() {
  d = undefined;
  dialog.close();
  nav.replaceChildren();
  main.innerHTML =
    '<section role="alert"><h1>Couldn’t open your records</h1><p>Check your browser storage and close other Headroom tabs. Your saved records have not been reset.</p><button class="primary">Try again</button></section>';
  main.querySelector("button").onclick = () => location.reload();
}
function accountMatches() {
  return !d?.accountUid || d.accountUid === headroomCloud.user()?.uid || sync.active;
}
function onboardingComplete() {
  return mode === "personal" && accountMatches() &&
    (d.onboardingComplete === true || ["spending", "bills", "saving"].includes(d.focus));
}
function canUseApp() {
  return !!headroomCloud.user() && onboardingComplete();
}
function enforceAccess() {
  if (!headroomCloud.user()) page = "Welcome";
  else if (!accountMatches()) page = "Account access";
  else if (!onboardingComplete()) page = "Setup";
}
async function enterAccount(showAccount = false) {
  if (!headroomCloud.user()) return;
  if (!sync.active && hasPersonal && localStorage.space !== "locked") await load();
  if (canUseApp()) {
    dialog.close();
    return go("Home");
  }
  const remote = headroomCloud.user().emailVerified
    ? await headroomCloud.fetchState(headroomCloud.user().uid)
    : null;
  const localVault = await records.read("vault:" + headroomCloud.user().uid);
  if (remote || localVault || showAccount) return accountSheet();
  if (localStorage.space === "locked") localStorage.removeItem("space");
  dialog.close();
  return go("Setup");
}
async function start() {
  try {
    await records.open();
    await headroomCloud.ready;
    hasPersonal =
      !!(await records.read("personal")) || localStorage.personal !== undefined;
    const locked = localStorage.space === "locked";
    if (headroomCloud.user() && hasPersonal && !locked) {
      await load();
      page = "Home";
    } else {
      d = blank();
      now = iso(new Date());
      month = now.slice(0, 7);
      page = "Welcome";
    }
    history.replaceState({ n: page, mode }, "", location.pathname);
    render();
    if (headroomCloud.user() && !hasPersonal) await enterAccount();
    else if (locked) await accountAction("open");
  } catch {
    recovery();
  }
}
const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0),
  spend = (arr) => sum(arr, (x) => (x.c >= 0 ? -x.v : 0)),
  income = (arr) => sum(arr, (x) => (x.c === -1 ? x.v : 0)),
  monthly = (m) => d.tx.filter((t) => t.date.startsWith(m)),
  balance = (i) =>
    sum(d.accounts, (a) => (i < 0 || a === d.accounts[i] ? a[1] : 0)) +
    sum(d.tx, (t) => (i < 0 || t.a === i ? t.v : 0));
function budget(m) {
  let rows = monthly(m),
    limits = d.limits[m] || names.map(() => 0),
    total = sum(limits),
    used = spend(rows);
  return {
    limits,
    total,
    used,
    left: total - used,
    values: names.map((_, i) => spend(rows.filter((t) => t.c === i))),
  };
}
const fmt = (n, full = false) =>
  (n < 0 ? "−" : "") +
  "N$" +
  (Math.abs(n) / 100).toLocaleString("en-US", {
    minimumFractionDigits: full || n % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  });
const big = (n) => `<div class=money>${digits(n)}</div>`;
const digits = (n) => {
  let [whole, cents] = fmt(n, true).split(".");
  return `<span>${whole.split("$")[0]}$</span>${whole.split("$")[1]}<span>.${cents}</span>`;
};
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const icon = (k) =>
  `<svg aria-hidden=true viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">${icons[k]}</svg>`;
const btn = (a, t, cl = "", label = "") =>
    `<button type=button data-a="${a}" class="${cl}" ${label ? 'aria-label="' + esc(label) + '"' : ""}>${t}</button>`,
  circle = (a, k, l = a) => btn(a, icon(k), "circle", l),
  link = (a) => btn(a, a, "link"),
  tile = (k, c) =>
    `<span class=tile style="${c ? "background:" + c + "25;color:color-mix(in srgb," + c + " 72%,var(--ink))" : ""}">${icon(k)}</span>`;
const moneyPair = (label, value) =>
  pair("<span>" + label + "</span>", "<b>" + fmt(value, true) + "</b>");
const pair = (a, b) => `<div class=pair>${a}${b}</div>`,
  head = (title, tail = "") =>
    `<header>${tabs.includes(page) ? "" : circle("Back", "ArrowLeft")}<h1>${title}</h1>${tail}</header>`,
  theme = () =>
    circle("Theme", localStorage.dark !== "0" ? "Moon" : "Sun", "Switch theme");
const hero = (title, n, sub) =>
  `<div class=hero><small>${title}</small>${big(n)}<small>${sub}</small></div>`;
const actions = (list) =>
  `<div class=actions>${list.map(([a, k]) => btn(a, "<span class=circle>" + icon(k) + "</span>" + a)).join("")}</div>`;
const track = (n, t, c = "var(--accent)") =>
  `<div class=track><i style="background:${c};width:${Math.min(100, (n * 100) / (t || 1))}%"></i></div>`;
const row = (a, k, n, sub = "", end = "", c) =>
  btn(
    a,
    tile(k, c) +
      `<div class=grow>${esc(n)}<small>${esc(sub)}</small></div>${end || icon("ChevronRight")}`,
    "line",
  );
const rows = (arr) =>
  arr
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((t) => {
      let id = d.tx.indexOf(t);
      let line = row(
        "Transaction:" + d.tx.indexOf(t),
        symbols[t.c] || "ArrowRightLeft",
        t.n,
        (names[t.c] || (t.c === -1 ? "Income" : "Transfer")) +
          " · " +
          t.date.slice(5),
        fmt(t.v, true),
        colors[t.c],
      );
      return !editable(t)
        ? line
        : "<div class=swipe>" +
            line +
            "<div class=tools>" +
            btn("Transaction:" + id, icon("Pencil") + "<br>Edit") +
            btn("Erase:" + id, icon("Trash2") + "<br>Delete") +
            "</div></div>";
    })
    .join("") || "<p>No transactions yet.</p>";
const monthName = (m) =>
    new Date(m + "-01T12:00").toLocaleString("en", { month: "long" }),
  pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const periods = { W: "Week", M: "Month", Y: "Year" };
const periodsUI = () =>
  "<div class=periods>" +
  Object.entries(periods)
    .map(([k, v]) => btn("Period:" + k, v, k === period ? "chosen" : ""))
    .join("") +
  "</div>";
function windowData() {
  const m = now.slice(0, 7),
    start =
      period === "W"
        ? shift(now, -((new Date(now + "T12:00").getDay() + 6) % 7))
        : period === "M"
          ? m + "-01"
          : now.slice(0, 4) + "-01-01";
  const tx = d.tx.filter(
    (t) => t.date >= start && t.date <= now && (account < 0 || t.a === account),
  );
  const groups = names
    .map((n, i) => ({ n, i, v: spend(tx.filter((t) => t.c === i)) }))
    .filter((g) => g.v)
    .sort((a, b) => b.v - a.v);
  const buckets = Array.from(
    {
      length:
        period === "W"
          ? 7
          : period === "Y"
            ? 12
            : Math.ceil(new Date(+m.slice(0, 4), +m.slice(5), 0).getDate() / 7),
    },
    (_, i) => {
      let key =
        period === "Y"
          ? now.slice(0, 5) + pad(i + 1)
          : shift(start, i * (period === "W" ? 1 : 7));
      return {
        key,
        label:
          period === "W"
            ? "Mon Tue Wed Thu Fri Sat Sun".split(" ")[i]
            : period === "Y"
              ? "JFMAMJJASOND"[i]
              : key.slice(-2),
        v: spend(
          tx.filter((t) =>
            period === "M"
              ? t.date >= key && t.date <= shift(key, 6)
              : t.date.startsWith(key),
          ),
        ),
      };
    },
  );
  return { tx, groups, buckets, total: spend(tx) };
}
function donut({ groups, total }) {
  let angle = 0;
  const stops = groups.map(({ i, v }) => {
    const start = angle;
    angle += (v / total) * 360;
    return colors[i] + " " + start + "deg " + angle + "deg";
  });
  return (
    '<div class=donut style="--fill:' +
    (total ? "conic-gradient(" + stops.join(",") + ")" : "var(--edge)") +
    '"><div><strong>' +
    (total >= 100000 ? "N$" + (total / 100000).toFixed(1) + "k" : fmt(total)) +
    "</strong><small>Spent</small></div></div><div class=legend>" +
    groups
      .map(({ n, i, v }) =>
        btn(
          "Breakdown:" + i,
          '<i style="background:' + colors[i] + '"></i>' + n,
          "",
          n + " " + fmt(v),
        ),
      )
      .join("") +
    "</div>" +
    (total
      ? ""
      : "<p>No spending this " + periods[period].toLowerCase() + ".</p>")
  );
}
function spendingRoom(m, acct = -1) {
  const b = budget(m),
    cash = balance(acct);
  const due = sum(
    d.bills.filter((x) => !x[3] && x[2] <= m + "-31"),
    (x) => x[1],
  );
  return { cash, due, b, room: Math.min(cash, b.total ? b.left : cash) - due };
}
function home() {
  const data = windowData(),
    m = now.slice(0, 7),
    total = balance(account),
    b = budget(m),
    goal = d.goals[0];
  return `<div class=compact><b>headroom</b><strong>${hidden ? "••••••" : fmt(total, true)}</strong>${circle("QuickExpense", "Plus", "Add expense")}</div>
 <header><div class=grow><h1>Dashboard</h1><small>${monthName(m)} ${m.slice(0, 4)}</small></div>${btn("Notifications", icon("Bell") + (billAlerts().length ? "<i></i>" : ""), "circle bell", "Bill reminders")}</header>
 ${headroomCloud.user() && !sync.active
   ? btn("Headroom account", "<span>Saved on this phone<small>Back up your records in My account</small></span>" + icon("ChevronRight"), "room")
   : ""}
 ${d.focus === "bills" && !d.bills.length
 ? btn("Bills", "Add your first bill " + icon("ChevronRight"), "room")
 : d.focus === "saving" && !d.goals.length
 ? btn("Savings goals", "Set your first savings goal " + icon("ChevronRight"), "room")
 : ""}
 <div class="hero balance">${pair(btn("Choose", (account < 0 ? "Total Balance" : esc(d.accounts[account][0])) + icon("ChevronDown")), circle("Hide", hidden ? "EyeOff" : "Eye", "Toggle balance"))}
 ${hidden ? "<div class=money>••••••</div>" : big(total)}
 <div class=flows>${[
   ["Income", "ArrowDownLeft", income(data.tx)],
   ["Expenses", "ArrowUpRight", data.total],
 ]
   .map(([n, k, v], i) =>
     btn(
       "Breakdown:" + (i ? "out" : "in"),
       "<small>" +
         icon(k) +
         " " +
         n +
         "</small><b>" +
         (hidden ? "••••" : fmt(v, true)) +
         "</b>",
     ),
   )
   .join("")}</div>
 ${account < 0 && !hidden ? btn("Room", "<span>After bills</span><b>" + fmt(spendingRoom(m).room, true) + "</b>" + icon("ChevronRight"), "room") : ""}</div>
 ${btn("Ask Headroom", icon("Sparkle") + "<span>Ask Headroom</span>" + icon("ChevronRight"), "askbar")}
 ${billNotice()}
 ${periodsUI()}
 <section class=box>${pair("<h2>" + { W: "Weekly", M: "Monthly", Y: "Yearly" }[period] + " Spending</h2>", btn("Insights", "Details " + icon("ChevronRight"), "link"))}${donut(data)}</section>
 ${pair("<h2>Transactions</h2>", btn("Transactions", "View all", "link"))}
 ${rows(
   data.tx
     .slice()
     .sort((a, b) => b.date.localeCompare(a.date))
     .slice(0, 6),
 )}
 ${row("Accounts", "Wallet", "Accounts", d.accounts.length + " tracked")}
 ${btn("Budget", pair(monthName(m) + " budget", b.total ? fmt(b.left) + " left" : "Set a budget") + (b.total ? track(b.used, b.total) : ""), "box")}
 ${goal ? btn("Savings goals", pair(esc(goal[0]), pct(goal[1], goal[2]) + "%") + track(goal[1], goal[2], "var(--green)"), "box goal") : ""}
 `;
}
function breakdown() {
  const data = windowData(),
    list = data.tx.filter((t) =>
      arg === "in" ? t.c === -1 : arg === "out" ? t.c >= 0 : t.c === +arg,
    ),
    v = arg === "in" ? income(list) : spend(list);
  return (
    head(names[arg] || (arg === "in" ? "Income" : "Expenses")) +
    periodsUI() +
    '<div class="hero detail" style="--tone:' +
    (colors[arg] || "var(--accent)") +
    '">' +
    big(v) +
    "<small>" +
    list.length +
    " transactions · " +
    esc(account < 0 ? "All accounts" : d.accounts[account][0]) +
    "</small></div>" +
    rows(list)
  );
}
function insights() {
  const { groups, total, buckets } = windowData(),
    peak = Math.max(...buckets.map((x) => x.v)),
    idx = selected < 0 ? buckets.findIndex((x) => x.v === peak) : selected;
  return (
    head("Statistics", circle("Reports", "FileText", "Reports")) +
    (account < 0
      ? ""
      : btn(
          "Choose",
          esc(d.accounts[account][0]) + icon("ChevronDown"),
          "chip",
        )) +
    periodsUI() +
    `<section class=box>${pair("<h2>Spending Flow</h2>", "<b>" + fmt(total) + "</b>")}<div class=bars>${buckets.map(({ key, label, v }, i) => btn("Bar:" + i, '<span><i style="height:' + (v / (peak || 1)) * 100 + '%"></i></span>' + label, idx === i ? "active" : "", key + " " + fmt(v))).join("")}</div><small>${period === "M" ? "Week of " : ""}${buckets[idx].key} · ${fmt(buckets[idx].v)}</small></section>
 ${btn("Ask Headroom", icon("Sparkle") + "<span>" + (groups.length ? esc(groups[0].n) + " accounts for " + pct(groups[0].v, total) + "% of spending this " + periods[period].toLowerCase() + "." : "No spending yet.") + " Ask Headroom</span>", "banner")}
 <h2>Top Categories</h2>${groups.map(({ n, i, v }) => btn("Breakdown:" + i, "<div class=row>" + tile(symbols[i], colors[i]) + "<div class=grow>" + n + "<small>" + pct(v, total) + "% of spending</small></div>" + fmt(v) + "</div>" + track(v, total, colors[i]), "box")).join("")}
 ${row("Trend", "ChartNoAxesCombined", "Monthly trend", "All accounts · Daily spending")}`
  );
}
function plan() {
  let b = budget(month);
  return (
    head(
      "Budget",
      btn(
        "Month",
        monthName(month) + " " + month.slice(0, 4) + icon("ChevronDown"),
        "chip",
      ) + theme(),
    ) +
    `<div class=kicker>${b.total ? "Left to spend" : "Spent this month"}</div>
${b.total ? pair(big(b.left), "<div class=right><h3>" + fmt(b.used) + "</h3><small>of " + fmt(b.total) + " spent</small></div>") : pair(big(b.used), btn("Allocate", "Set a budget", "link"))}
<div class=segments>${b.values.map((v, i) => (v ? `<i style="background:${colors[i]};flex:${v}"></i>` : "")).join("")}<i style="flex:${Math.max(b.left, 0)}"></i></div>
${pair("<h2>Where it went</h2>", btn("Allocate", "Edit", "link"))}
${names
  .map((n, i) => {
    let v = b.values[i],
      l = b.limits[i];
    return btn(
      "Category:" + i,
      `${tile(symbols[i])}<div class=grow>${n}<small>${pct(v, b.used)}% of spend · ${l ? pct(v, l) + "% of limit" : "No limit"} ${l && v > l ? " · Over" : v && v === l ? " · Maxed" : l && v >= l * 0.85 ? " · Near limit" : ""}</small></div><div class=right><b>${fmt(v)}</b><small>of ${fmt(l)}</small></div>`,
      "cat",
    ).replace('class="cat"', 'class="cat" style="--c:' + colors[i] + '"');
  })
  .join("")}`
  );
}
function trend() {
  let m = now.slice(0, 7),
    b = budget(m),
    prev = spend(monthly(shift(m + "-01", -1).slice(0, 7))),
    diff = b.used - prev,
    day = +now.slice(-2),
    top = b.values.indexOf(Math.max(...b.values));
  let days = Array.from({ length: day }, (_, i) =>
      spend(d.tx.filter((t) => t.date === m + "-" + pad(i + 1))),
    ),
    max = Math.max(1, ...days);
  let points = days.map((v, i) => [
      (i * 316) / Math.max(1, day - 1) + 2,
      109 - (v * 104) / max,
    ]),
    path = "M" + points[0];
  points.slice(1).forEach(([x, y], i) => {
    let [a, h] = points[i],
      mid = (a + x) / 2;
    path += ` C${mid} ${h} ${mid} ${y} ${x} ${y}`;
  });
  return (
    head("Monthly trend") +
    `<div class=hero>${pair("<small id=point>Spent this month</small>", "<span class=chip>" + (prev ? (diff <= 0 ? "↓ " : "↑ ") + pct(Math.abs(diff), prev) + "% vs last" : "No prior spend") + "</span>")}${big(b.used)}<svg class=chart role=slider tabindex=0 aria-label="Daily spending" aria-valuemin="1" aria-valuemax="${day}" aria-valuenow="${day}" viewBox="0 0 320 112" preserveAspectRatio="none"><path d="${path} L318 112 H2 Z" fill="#292929"/><path d="${path}" stroke="white" fill="none" stroke-width="2.5"/><circle r="4" fill="white" cx="${points.at(-1)[0]}" cy="${points.at(-1)[1]}"/></svg></div>
${report(m)}`
  );
}

function group(title, links) {
  return (
    "<section class=profileGroup><h2>" +
    title +
    "</h2><div>" +
    links
      .map(([label, k, color, detail = "", state = "", action = label]) =>
        btn(
          action,
          tile(k, color) +
            "<span class=grow>" +
            label +
            "</span>" +
            (detail
              ? '<small class="' + state + '">' + esc(detail) + "</small>"
              : "") +
            icon("ChevronRight"),
          "line",
        ),
      )
      .join("") +
    "</div></section>"
  );
}
function settingsView() {
  const dark = localStorage.dark !== "0";
  const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  return head("Settings") +
    group("Your account", [
      ["Edit name", "UserRound", "#428aff", d.name, "", "Rename"],
      ["Your focus", "Target", "#20bf93", "", "", "Personalise"],
      ["My account", "ArrowRightLeft", "#20bf93", sync.active ? "Connected" : "Sign in", "", "Headroom account"],
      ...(sync.active ? [["Lock Headroom", "EyeOff", "#a284ff", "", "", "Lock"]] : []),
    ]) +
    group("On this phone", [
      ["Appearance", dark ? "Moon" : "Sun", "#a284ff", dark ? "Dark" : "Light", "", "Theme"],
      ["Hide balance", hidden ? "EyeOff" : "Eye", "#428aff", hidden ? "On" : "Off", "", "Hide"],
      ["Notifications", "Bell", "#ff985e"],
      ...(!installed ? [["Add to Home Screen", "Plus", "#20bf93", "", "", "InstallHelp"]] : []),
    ]) +
    group("Privacy & storage", [
      ["How data is saved", "FileText", "#44bdd2", "", "", "StorageInfo"],
      ["Download a copy", "Download", "#428aff", "", "", "ExportInfo"],
      ["Privacy & terms", "FileText", "#a284ff", "", "", "Legal"],
      ["Check for updates", "Repeat", "#20bf93", "", "", "CheckUpdate"],
      ["Delete account", "Trash2", "#ff748a", "", "", "DeleteAccount"],
    ]);
}
function profileView() {
  const initials = d.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0])
    .join("")
    .toUpperCase();
  const pending = billList().filter((x) => !x.b[3]),
    next = pending[0];
  const due = next
    ? next.kind === "later"
      ? billDate(next.b[2])
      : next.text.split(" · ")[0]
    : d.bills.length
      ? "All paid"
      : "";
  const count = (list, unit) =>
    list.length
      ? list.length + " " + unit + (list.length === 1 ? "" : "s")
      : "";
  const completed = d.goals.filter((g) => g[1] >= g[2]).length;
  const waves = Array.from(
    { length: 20 },
    (_, i) =>
      `<path d="M ${108 + i * 6} -10 C ${230 + i * 4} 22 ${180 + i * 4} ${96 - i * 3} 380 ${106 - i * 4}"/>`,
  ).join("");
  const shortcuts = [
    ["Accounts", "Wallet"],
    ["Transactions", "ArrowRightLeft"],
    ["Reports", "ChartNoAxesCombined"],
  ];
  return (
    head(
      "Profile",
      circle(
        "Theme",
        localStorage.dark !== "0" ? "Sun" : "Moon",
        localStorage.dark !== "0" ? "Use light theme" : "Use dark theme",
      ),
    ) +
    `<section class=identity>
 <svg class=engraving viewBox="0 0 350 110" preserveAspectRatio="none" aria-hidden=true>${waves}</svg>
 ${btn("Rename", "<span class=monogram>" + esc(initials) + "</span><span class=grow>" + esc(d.name) + "<small>" + (sync.active ? "Connected account" : "On this device") + " · NAD</small></span><span class=editName>" + icon("Pencil") + "</span>", "who", "Edit profile for " + d.name)}
 <div class=shortcuts>${shortcuts.map(([label, k]) => btn(label, icon(k) + label)).join("")}</div></section>` +
    group("Financial planning", [
      ["Bills", "Calendar", "#ff985e", due, next?.kind || ""],
      [
        "Savings goals",
        "Target",
        "#20bf93",
        completed
          ? completed + " of " + d.goals.length + " reached"
          : count(d.goals, "goal"),
      ],
      ["Subscriptions", "Repeat", "#a284ff", count(d.subscriptions, "plan")],
      ["Debts", "Wallet", "#ff748a", count(d.debts, "debt")],
    ]) +
    group("Tools & settings", [
      [
        "Headroom account",
        "Settings",
        "#428aff",
        sync.active ? "Sync" : "Sign-in",
      ],
      ["Ask Headroom", "Sparkle", "#428aff"],
      [
        "Business",
        "BriefcaseBusiness",
        "#44bdd2",
        count(d.projects, "project"),
      ],
      ["Settings", "Settings", "#9299ad"],
    ])
  );
}
const report = (m) =>
  `<div class=box><h2>${monthName(m)} ${m.slice(0, 4)}</h2><br>Income · ${fmt(income(monthly(m)))}<br>Expenses · ${fmt(spend(monthly(m)))}<br>Net · ${fmt(income(monthly(m)) - spend(monthly(m)))}</div>`;
const accountList = () =>
  d.accounts
    .map(([n, v, k], i) =>
      row(
        "Account:" + i,
        k === "Savings" ? "Target" : "Wallet",
        n,
        k,
        fmt(balance(i), true) + " " + icon("ChevronRight"),
      ),
    )
    .join("");
const menu = (items) =>
  items
    .map(([n, k, s]) => row(n, k, n === "AddBill" ? "Add bill" : n, s))
    .join("");
const field = (label, name, value = "", type = "text", extra = "") =>
  `<label>${label}<input required name="${name}" type="${type}" value="${esc(value)}" ${type === "number" ? "min=0 step=0.01 max=999999999 inputmode=decimal" : ""} ${extra}></label>`;
const cash = (l, v = "", name = "v") => field(l, name, v, "number");
const select = (l, n, opts, i = 0) =>
  `<label>${l}<select name="${n}">${opts.map((s, j) => `<option value="${j}" ${j == i ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>`;
const acc = (a = account, n = "a", l = "Account") =>
  select(
    l,
    n,
    d.accounts.map((x) => x[0]),
    a,
  );
const form = (action, content, title = "Save") =>
  `<form data-form="${action}">${content}<button class=primary>${title}</button></form>`;
const dateField = (v = now) => field("Date", "date", v, "date");
function editable(t) {
  return t && t.c !== -2 && !d.bills.some((b) => b[5] === t.id);
}
function entry() {
  let t = d.tx[arg],
    inc = page === "Income" || t?.c === -1;
  if (!t)
    return (
      head("Add Transaction", circle("Scan", "ScanLine", "Scan receipt")) +
      form(
        "entry",
        `
  <div class=periods>${["Expense", "Income"].map((x) => btn("Kind:" + x, x, x === page ? "chosen" : "")).join("")}</div>
  <label class=amount>Amount · NAD<input aria-label="Amount" name=v type=number inputmode=decimal min=0.01 max=999999999 step=0.01 placeholder="0.00" required></label>
  <fieldset ${inc ? "hidden disabled" : ""}><legend>Select category</legend>${names.map((n, i) => `<label><input type=radio name=c value="${i}" ${i === 2 ? "checked" : ""}><span>${icon(symbols[i])}</span>${n}</label>`).join("")}</fieldset>` +
          field(
            "Description",
            "n",
            "",
            "text",
            'maxlength=70 placeholder="Add a description"',
          ) +
          dateField() +
          acc(),
        "Save transaction",
      )
    );
  return (
    head("Edit transaction") +
    form(
      "entry",
      cash("Total (N$)", t ? Math.abs(t.v) / 100 : "") +
        field(
          inc ? "Income source" : "Merchant or description",
          "n",
          t?.n || "",
          "text",
          'maxlength=70 placeholder="Merchant or description"',
        ) +
        acc(t?.a) +
        (inc ? "" : select("Category", "c", names, t?.c ?? 2)) +
        dateField(t?.date),
      "Save " + (inc ? "income" : "expense"),
    ) +
    (t ? btn("Remove", "Delete transaction", "secondary") : "")
  );
}
const collections = {
  "Savings goals": ["goals", "Target", "Target"],

  Subscriptions: ["subscriptions", "Repeat", "Next renewal"],
  Debts: ["debts", "Wallet", "Due date"],
  Projects: ["projects", "BriefcaseBusiness", "Expenses"],
  Receivables: ["receivables", "FileText", "Due date"],
};
function collection() {
  let [k, ic] = collections[page],
    items = d[k],
    goal = k === "goals",
    project = k === "projects",
    total = sum(items, (x) => x[1]);
  return (
    head(page, circle("Record", "Plus", "Add record")) +
    hero(
      goal ? "Total reserved" : project ? "Revenue" : "Tracked total",
      total,
      "NAD · " + items.length + " records",
    ) +
    (items
      .map(([n, v, z], i) =>
        goal
          ? btn(
              "Record:" + i,
              `${pair(esc(n), icon("ChevronRight"))}<h3>${fmt(v)}</h3><small>of ${fmt(z)} target</small>${track(v, z, "var(--green)")}`,
              "box",
            )
          : row(
              "Record:" + i,
              ic,
              n,
              project ? "Expenses " + fmt(z) : z,
              fmt(v),
            ),
      )
      .join("") || "<p>Tap + to add your first record.</p>")
  );
}
let photo,
  scanRun = 0;
function scanner() {
  return (
    head("Scan receipt") +
    `<div class=studio>
 <div class=scope><div id=paper><div class=emptyScan>${icon("ScanLine")}<h2>Scan a receipt</h2><p>Include the merchant, date and total in one clear photo.</p></div></div></div>
 <p id=reading role=status>Photos are processed on this device.</p>
 <div class=sources><input hidden id=file type=file accept="image/*"><input hidden id=camera type=file accept="image/*" capture=environment>
 ${btn("Camera", icon("ScanLine") + " Take photo", "primary") + btn("Upload", "Upload receipt", "secondary")}</div>
 <div id=review hidden><div class=row><span class=logo>${icon("Sparkle")}</span><div class=grow><h2>Review receipt</h2><small id=note></small></div>${btn("Again", "Retake", "link")}</div>
 ${form("entry", field("Merchant", "n", "", "text", "maxlength=70") + dateField() + "<details hidden id=items><summary></summary><div></div></details>" + select("Category", "c", names, 2) + acc() + cash("Total (N$)"), "Save expense")}
 </div></div>`
  );
}
function clearScan() {
  scanRun++;
  receiptJob?.terminate();
  receiptJob = null;
  if (photo?.startsWith("blob:")) URL.revokeObjectURL(photo);
  photo = null;
}
function startScan(file) {
  clearScan();
  photo = URL.createObjectURL(file);
  const studio = $(".studio");
  studio.classList.add("processing");
  $(".sources").hidden = true;
  $("#reading").textContent = "Preparing receipt…";
  $("#paper").innerHTML = '<img alt="Receipt" id=photo><i class=beam></i>';
  const img = $("#photo");
  img.src = photo;
  readReceipt(img, scanRun);
}
function revealReceipt(img, lines, total, merchant) {
  const form = $("#review form"),
    fields = form.elements;
  fields.v.value = total || "";
  fields.n.value = merchant?.slice(0, 70) || "";
  receiptAssist(form, lines);
  const raw = lines.join(" ");
  const match =
    raw.match(/\b(\d{4})[-/](\d\d)[-/](\d\d)\b/) ||
    raw.match(/\b(\d\d)[-/](\d\d)[-/](\d{4})\b/);
  if (match) {
    let date =
      match[1].length === 4
        ? match.slice(1).join("-")
        : match.slice(1).reverse().join("-");
    if (date <= now && iso(new Date(date + "T12:00")) === date)
      fields.date.value = date;
  }
  const category = [
    /rent|housing/i,
    /coffee|cafe|restaurant|pizza|burger/i,
    /spar|grocer|checkers|woolworth/i,
    /clothing|fashion/i,
    /fuel|taxi|petrol/i,
    /cinema|theatre/i,
  ].findIndex((r) => r.test(raw));
  if (category >= 0) fields.c.value = category;
  const items = lines.filter(
    (x) =>
      /[a-z]{2}/i.test(x) &&
      /\d[.,]\d{2}\s*$/.test(x) &&
      !/total|tax|vat|change|cash|paid|balance|discount|saving|amount|card|tender/i.test(
        x,
      ),
  );
  if (items.length) {
    const details = $("#items");
    details.hidden = false;
    details.querySelector("summary").textContent =
      items.length + " possible line items";
    details.querySelector("div").innerHTML = items.map(esc).join("<br>");
  }
  $("#note").textContent = total
    ? "Check all fields before saving."
    : "Enter the total and check the details.";
  const studio = $(".studio"),
    paper = $("#paper"),
    before = paper.getBoundingClientRect();
  studio.classList.remove("processing");
  studio.classList.add("reviewing");
  $("#review").hidden = false;
  $("#reading").textContent = total
    ? "Review the suggested details"
    : "Check the photo and enter missing details";
  const after = paper.getBoundingClientRect();
  if (!reduce.matches)
    paper.animate(
      [
        {
          transformOrigin: "top left",
          transform:
            "translate(" +
            (before.x - after.x) +
            "px," +
            (before.y - after.y) +
            "px) scale(" +
            before.width / after.width +
            ")",
        },
        { transformOrigin: "top left", transform: "none" },
      ],
      { duration: 560, easing: "cubic-bezier(.2,.86,.2,1)" },
    );
  paper.onclick = () => {
    sheet(
      "Receipt",
      '<img style="width:100%;max-height:72dvh;object-fit:contain" alt="Receipt preview">',
    );
    dialog.querySelector("img").src = photo;
  };
  paper.tabIndex = 0;
  paper.role = "button";
  paper.setAttribute("aria-label", "Enlarge receipt");
  paper.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      paper.click();
    }
  };
}
function finishScan(t, old, priorBudget) {
  const b = budget(t.date.slice(0, 7)),
    studio = $(".studio");
  studio.classList.add("complete");
  $("#review").inert = true;
  studio.insertAdjacentHTML(
    "beforeend",
    `<div class=summary role=status><strong>${icon("Check")} Added to your expenses</strong>
 <div class=box>${pair("<b>" + esc(t.n) + "</b>", "<b>" + fmt(t.v, true) + "</b>")}<small>${names[t.c]} · ${esc(d.accounts[t.a][0])}</small></div>
 <div class=box>${monthName(t.date.slice(0, 7))} spending<br><b>${fmt(b.used)}${b.total ? " of " + fmt(b.total) : ""}</b>${b.total ? track(b.used, b.total) : ""}</div>
 ${btn("Again", "Scan another", "secondary") + btn("Back", "Done", "primary")}</div>`,
  );
  scrollTo(0, 0);
  if (!reduce.matches && b.total)
    $(".summary i").animate(
      [
        { width: Math.min(100, (100 * priorBudget) / b.total) + "%" },
        { width: $(".summary i").style.width },
      ],
      { duration: 720, delay: 520, fill: "both", easing: "ease-out" },
    );
  feedback = { old, t, priorBudget, scanned: true };
  const id = scanRun;
  setTimeout(() => {
    if (id === scanRun && page === "Scan") history.back();
  }, 3200);
}
function welcome() {
  return `<section class=intro><div class=brand>${icon("Check")} headroom</div>
<div class=introCopy><h1>More room<br>to live.</h1><p>See what’s left to spend after your bills are covered.</p></div>
<div class=deck aria-hidden=true><div class=slip>${icon("Check")}<i></i><i></i><i></i></div><div class=pass><span>${icon("Sparkle")} headroom</span><svg class=weave viewBox="0 0 280 170">${Array.from({ length: 16 }, (_, i) => `<path d="M -20 ${70 + i * 7} Q 60 ${185 + i * 5} 160 ${80 + i * 6} T 310 ${60 + i * 7}"/>`).join("")}</svg></div></div>
<div class=introActions>${btn("NewAccount", "Create account", "primary")}${btn("Headroom account", "Sign in", "secondary") }<a class="legal" href="/privacy.html">Privacy &amp; terms</a></div></section>`;
}
function setup() {
  return (
    head("Make Headroom yours", circle("Headroom account", "UserRound", "My account")) +
    `<div class=setupPanel data-step="1"><form data-form=welcome>
<div class=setupProgress aria-label="Setup progress">
  <span aria-current="step">01 <b>Your priorities</b></span>
  <span>02 <b>Your plan</b></span>
</div>
<section>
<div class=setupIcon>${icon("Wallet")}</div>
<h2>What brings you here?</h2><p>Choose what you’d like Headroom to help with first.</p>
<label>Your main focus<select name=focus>
<option value=spending>Understand my spending</option>
<option value=bills>Stay on top of bills</option>
<option value=saving>Build my savings</option>
</select></label>
${field("Your name", "n", mode === "personal" ? d.name : "", "text", "maxlength=60 autocomplete=given-name") + cash("Starting balance (N$)", mode === "personal" ? d.accounts[0][1] / 100 : 0)}
${btn("Next", 'Continue ' + icon("ArrowUpRight"), "primary")}
<small class=setupNote>Your records save on this phone when you finish setup.</small>
</section>
<section hidden>
<div class=setupIcon>${icon("ChartPie")}</div>
<h2>Give your plan a start</h2><p>Add a savings goal and monthly budget, or leave them for later.</p>

<label>A savings goal (optional)<input name=goal maxlength=70 placeholder="Emergency fund, holiday…"></label>
<label>Goal amount (N$)<input type=number name=target min=0 max=999999999 step=.01 inputmode=decimal value=0></label>
${field("Monthly budget (N$)", "budget", 0, "number", "disabled")}
<div id=split></div>
<button class=primary>Start tracking</button>${btn("Previous", "Back", "link")}
</section>
</form></div>`
  );
}
function updateSplit() {
  const controls = [...document.querySelectorAll("#split input")];
  const amounts = controls.map((el) => +el.value);
  const total = amounts.reduce((a, b) => a + b, 0);
  controls.forEach((el, i) => {
    el.previousElementSibling.querySelector("b").textContent = fmt(amounts[i]);
    $("#split .segments").children[i].style.flex = amounts[i];
  });
  const limit = Math.round(+main.querySelector("[name=budget]").value * 100);
  $("#remaining").textContent =
    total > limit
      ? fmt(total - limit) + " over limit"
      : fmt(limit - total) + " unallocated";
  return amounts;
}
function splitBudget() {
  const v = Math.round(+main.querySelector("[name=budget]").value * 100);
  let left = v;
  const parts = [35, 15, 20, 10, 10]
    .map((p) => {
      let n = Math.floor((v * p) / 100);
      left -= n;
      return n;
    })
    .concat(left);
  $("#split").innerHTML =
    v > 0
      ? "<div id=remaining></div><div class=segments>" +
        parts
          .map(
            (x, i) =>
              '<i style="background:' + colors[i] + ";flex:" + x + '"></i>',
          )
          .join("") +
        "</div>" +
        parts
          .map(
            (x, i) =>
              pair("<span>" + names[i] + "</span>", "<b>" + fmt(x) + "</b>") +
              '<input type=range aria-label="' +
              names[i] +
              '" min=0 max="' +
              v +
              '" value="' +
              x +
              '" style="accent-color:' +
              colors[i] +
              '">',
          )
          .join("")
      : "";
  if (v > 0) updateSplit();
  return parts;
}
function view() {
  if (page === "Welcome") return welcome();
  if (page === "Account access") return head("Sign in to your account") +
    "<p>The records on this phone belong to another account. Sign in with that account to open them.</p>" +
    btn("Cloud:logout", "Sign out", "primary") +
    btn("Headroom account", "My account", "secondary");
  if (page === "Setup") return setup();
  if (page === "Scan") return scanner();

  if (page === "Bills") return billsView();
  if (collections[page]) return collection();
  switch (page) {
    case "Home":
      return home();
    case "Budget":
      return plan();
    case "Insights":
      return insights();
    case "Trend":
      return trend();
    case "Breakdown":
      return breakdown();
    case "Accounts":
      return (
        head(page, circle("Add", "Plus", "Add account")) +
        hero(
          "Total tracked balance",
          balance(-1),
          d.accounts.length + " tracked accounts · NAD",
        ) +
        actions([
          ["Add", "Plus"],
          ["Transfer", "ArrowRightLeft"],
          ["Activity", "Search"],
        ]) +
        "<br><br><h2>Your accounts</h2>" +
        accountList()
      );
    case "Profile":
      return profileView();
    case "Settings":
      return settingsView();
    case "Expense":
    case "Income":

    case "Transaction":
      return entry();
    case "Account":
      return (
        head(
          esc(d.accounts[arg][0]),
          circle("Opening", "Pencil", "Edit account"),
        ) +
        hero("Balance", balance(+arg), d.accounts[arg][2]) +
        btn("Reconcile", "Check balance", "secondary") +
        rows(d.tx.filter((t) => t.a == arg))
      );
    case "Transactions":
      return (
        head(page) +
        '<input id=search type=search aria-label="Search transactions" placeholder="Search transactions"><select id=filter aria-label="Filter transactions"><option value="">All transactions</option><option value="-1">Income</option><option value="-2">Transfers</option>' +
        names
          .map((n, i) => '<option value="' + i + '">' + n + "</option>")
          .join("") +
        "</select><section>" +
        rows(d.tx) +
        "</section>"
      );
    case "Allocate":
      return (
        head(page) +
        "<small>" +
        monthName(month) +
        " · Planned budget</small><h3 id=total>" +
        fmt(budget(month).total) +
        "</h3><br>" +
        form(
          "allocate",
          names
            .map(
              (n, i) =>
                `<div class=row>${tile(symbols[i], colors[i])}<b class=grow>${n}</b><div style="width:32%">${field("N$", "c" + i, budget(month).limits[i] / 100, "number", 'aria-label="' + n + '"')}</div></div><input type=range aria-label="${n} slider" max="${Math.max(20000, budget(month).limits[i] / 100)}" value="${budget(month).limits[i] / 100}">`,
            )
            .join(""),
          "Review budget",
        )
      );
    case "Category":
      return (
        head(names[arg]) +
        hero(
          "Spent in " + monthName(month),
          budget(month).values[arg],
          "Limit " + fmt(budget(month).limits[arg]),
        ) +
        btn("Allocate", "Edit limits", "secondary") +
        rows(monthly(month).filter((t) => t.c == arg))
      );
    case "Reports":
      return (
        head(page) +
        [...new Set([now.slice(0, 7), ...d.tx.map((t) => t.date.slice(0, 7))])]
          .sort()
          .reverse()
          .map(report)
          .join("")
      );
    case "Business":
      let rev = sum(d.projects, (x) => x[1]),
        cost = sum(d.projects, (x) => x[2]);
      return (
        head(page) +
        hero("Project cash profit", rev - cost, "Projects · NAD") +
        pair(
          "<div class=box><small>Revenue</small><h3>" +
            fmt(rev) +
            "</h3></div>",
          "<div class=box><small>Expenses</small><h3>" +
            fmt(cost) +
            "</h3></div>",
        ) +
        menu([
          ["Projects", "BriefcaseBusiness", "Edit revenue and expenses"],
          ["Receivables", "FileText", "Expected client payments"],
        ])
      );
    case "Ask Headroom":
      return chatView();
  }
}
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let receiptJob, feedback;
function collapse() {
  const bar = $(".compact");
  if (!bar) return;
  const fraction = Math.min(1, Math.max(0, (scrollY - 142) / 85));
  bar.style.transform = "translateY(" + (fraction - 1) * 105 + "%)";
  bar.inert = fraction < 0.9;
}
addEventListener("scroll", collapse, { passive: true });
function showSaved({ old, t, priorBudget, scanned }) {
  const b = budget(t.date.slice(0, 7)),
    end = balance(account),
    number = page === "Home" && !hidden ? $(".hero .money") : null;
  const toast = document.createElement("div");
  toast.className = "saved";
  toast.role = "status";
  toast.innerHTML =
    pair(
      "<span>" + icon("Check") + " " + esc(t.n) + "</span>",
      fmt(t.v, true),
    ) +
    (t.c >= 0 && b.total
      ? "<small>" +
        monthName(t.date.slice(0, 7)) +
        " · " +
        fmt(b.used) +
        " of " +
        fmt(b.total) +
        "</small>" +
        track(b.used, b.total)
      : "");
  if (!scanned) document.body.append(toast);
  setTimeout(() => toast.remove(), 2550);
  if (reduce.matches) return;
  if (t.c >= 0 && b.total)
    for (let el of document.querySelectorAll(
      '.saved .track i,main[data-page="Home"] [data-a="Budget"] .track i',
    )) {
      if (main.contains(el) && !t.date.startsWith(now.slice(0, 7))) continue;
      el.animate(
        [
          { width: Math.min(100, (100 * priorBudget) / b.total) + "%" },
          { width: el.style.width },
        ],
        { duration: 650, easing: "ease-out" },
      );
    }
  if (number && old !== end) {
    let start = performance.now();
    function tick(time) {
      if (!number.isConnected) return;
      const p = Math.min(1, Math.max(0, (time - start) / 620));
      number.innerHTML = digits(Math.round(end + (old - end) * (1 - p) ** 3));
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
}
let library;
async function readReceipt(img, id) {
  const status = $("#reading");
  let lines = [],
    merchant,
    total;
  const start = performance.now();
  let worker;
  try {
    if (!navigator.onLine) throw Error("Offline");
    library ??= new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = "/ocr/tesseract.min.js";
      s.onload = ok;
      s.onerror = () => {
        library = null;
        fail();
      };
      document.head.append(s);
    });
    await library;
    if (!img.isConnected) return;
    let timer;
    worker = await Promise.race([
      new Promise(
        (_, reject) =>
          (timer = setTimeout(() => reject(Error("Timeout")), 20000)),
      ),
      Tesseract.createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        workerBlobURL: false,
        corePath: "/ocr/tesseract-core-lstm.wasm.js",
        langPath: location.origin + "/ocr",
        gzip: false,
        logger: (m) => {
          if (m.status === "recognizing text")
            status.textContent =
              "Reading receipt · " + Math.round(m.progress * 100) + "%";
        },
      }),
    ]).finally(() => clearTimeout(timer));
    if (!img.isConnected) return;
    receiptJob = worker;
    await img.decode();
    let canvas = document.createElement("canvas"),
      scale = Math.min(1, 1900 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = img.naturalWidth * scale;
    canvas.height = img.naturalHeight * scale;
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const {
      data: { text, blocks },
    } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    if (!img.isConnected) return;
    const marks = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    marks.setAttribute("viewBox", "0 0 " + canvas.width + " " + canvas.height);
    marks.classList.add("marks");
    let idx = 0;
    for (const row of (blocks || []).flatMap((b) =>
      b.paragraphs.flatMap((p) => p.lines),
    )) {
      if (!row.text.trim() || idx >= 10) continue;
      let { x0, y0, x1, y1 } = row.bbox;
      const rect = document.createElementNS(marks.namespaceURI, "rect");
      for (const [k, v] of Object.entries({
        x: x0 - 5,
        y: y0 - 6,
        width: x1 - x0 + 10,
        height: y1 - y0 + 12,
        rx: 6,
      }))
        rect.setAttribute(k, v);
      rect.style.animationDelay = idx++ * 85 + "ms";
      marks.append(rect);
    }
    status.textContent = "Checking receipt details…";
    img.parentElement.append(marks);
    if (!reduce.matches)
      await new Promise((ok) => setTimeout(ok, Math.min(1140, idx * 85 + 360)));
    marks.remove();
    lines = text.split(/\n/).map((x) => x.trim());
    merchant = lines.find(
      (x) => /[a-z]{3}/i.test(x) && !/total|receipt|invoice/i.test(x),
    );
    let line = lines
      .slice()
      .reverse()
      .find(
        (x) =>
          /\b(total|amount due)\b/i.test(x) &&
          !/sub|tax|vat|saving|balance|change|tender/i.test(x) &&
          /\d[.,]\d\d\b/.test(x),
      );
    total = line
      ?.match(/[\d, ]+[.,]\d\d\b/g)
      ?.at(-1)
      ?.trim()
      .replace(/[, ](?=.*[.,])/g, "")
      .replace(",", ".");
  } catch {
    status.textContent = "Couldn’t read this photo. Enter details manually.";
  } finally {
    worker?.terminate();
    if (worker === receiptJob) receiptJob = null;
    if (id === scanRun && img.isConnected) {
      if (!reduce.matches)
        await new Promise((ok) =>
          setTimeout(ok, Math.max(0, 1750 - (performance.now() - start))),
        );
      if (id === scanRun && img.isConnected)
        revealReceipt(img, lines, total, merchant);
    }
  }
}

let record, planDraft;
function render() {
  cancelQuestion?.();
  document.documentElement.classList.toggle("dark", localStorage.dark !== "0");
  enforceAccess();
  let previous = main.dataset.page;
  main.dataset.page = page;
  main.innerHTML = view();
  if (sync.active && ["Home", "Profile"].includes(page)) {
    main
      .querySelector("header > :last-child")
      ?.insertAdjacentHTML(
        "beforebegin",
        btn(
          "Headroom account",
          '<span data-sync role="status">' + esc(sync.message) + "</span>",
          "syncState",
        ),
      );
    queueMicrotask(sync.resume);
  }
  if (mode === "personal") remindBills();
  else $(".billToast")?.remove();
  if (page === "Ask Headroom") {
    const log = $(".conversation");
    log.scrollTop = log.scrollHeight;
  }
  collapse();
  if (previous && previous !== page && !reduce.matches)
    main.animate(
      [
        {
          opacity: 0.45,
          transform: tabs.includes(page)
            ? "translateY(8px)"
            : "translateY(30px)",
        },
        { opacity: 1, transform: "none" },
      ],
      { duration: 245, easing: "cubic-bezier(.2,.8,.3,1)" },
    );
  if (previous === "Scan" && page !== "Scan") clearScan();
  if (feedback) {
    showSaved(feedback);
    feedback = null;
  }

  nav.hidden = !canUseApp() || !tabs.includes(page);
  nav.innerHTML = tabs
    .map((n, i) =>
      btn(
        n,
        icon(tabIcons[i]) + (n === "New" ? "" : n === "Insights" ? "Stats" : n),
        n === "New" ? "create" : "",
        n === "New" ? "New transaction" : n,
      ),
    )
    .join("");
  nav.children[tabs.indexOf(page)]?.setAttribute("aria-current", "page");
  if (page === "Trend") {
    let chart = $(".chart"),
      pts = chart
        .querySelector("path")
        .getAttribute("d")
        .match(/[0-9.]+/g)
        .map(Number),
      day = +now.slice(-2);
    function pick(i) {
      i = Math.min(day, Math.max(1, i));
      let j = (i - 1) * 6;
      chart.setAttribute("aria-valuenow", i);
      let dot = chart.querySelector("circle");
      dot.setAttribute("cx", pts[j]);
      dot.setAttribute("cy", pts[j + 1]);
      let date = now.slice(0, 8) + pad(i);
      $("#point").textContent =
        date + " · " + fmt(spend(d.tx.filter((t) => t.date === date)));
    }
    chart.onpointerdown = chart.onpointermove = (e) => {
      if (e.buttons || e.type === "pointerdown")
        pick(1 + Math.round(((day - 1) * e.offsetX) / chart.clientWidth));
    };
    chart.onkeydown = (e) => {
      if (e.key.startsWith("Arrow"))
        pick(
          +chart.getAttribute("aria-valuenow") +
            (e.key === "ArrowRight" ? 1 : -1),
        );
    };
  }
}
function go(n, i = "") {
  history.pushState(
    { n, i, mode, txId: n === "Transaction" ? d.tx[i]?.id : undefined },
    "",
    "#" + encodeURIComponent(n),
  );
  page = n;
  arg = i;

  render();
  scrollTo(0, 0);
}
onpopstate = (e) => {
  if (!d) return;
  dialog.close();
  const landing = mode === "personal" ? "Home" : "Welcome";
  page = e.state?.n || landing;
  if (mode !== "personal" && page !== "Setup") page = "Welcome";
  if (
    (page === "Setup" && hasPersonal) ||
    (page === "Welcome" && mode === "personal")
  )
    page = landing;
  arg = e.state?.i ?? "";
  if (page === "Transaction") {
    arg = d.tx.findIndex((t) => t.id === e.state?.txId);
    if (!editable(d.tx[arg])) {
      page = "Transactions";
      arg = "";
    }
  }
  if (e.state?.mode && e.state.mode !== mode) {
    page = landing;
    arg = "";
  }
  try {
    render();
  } catch {
    go(landing);
  }
};
function sheet(n, s) {
  if (!dialog.isConnected) return;
  dialog.innerHTML = pair("<h2>" + n + "</h2>", circle("Close", "X")) + s;
  if (!dialog.open) dialog.showModal();
}
const confirmAction = (n, msg, a) =>
  sheet(
    n,
    "<p>" +
      msg +
      "</p>" +
      btn(a, "Confirm", "primary") +
      btn("Close", "Cancel", "secondary"),
  );
async function action(a, i) {
  if (saving || !d || dialog.dataset.busy) return;
  const accountActions = ["NewAccount", "Headroom account", "Cloud", "Close", "Back"];
  if (!headroomCloud.user() && !accountActions.includes(a)) {
    render();
    return accountSheet("register");
  }
  if (!canUseApp() && !accountActions.concat(["Next", "Previous"]).includes(a)) {
    render();
    return;
  }
  switch (a) {
    case "Personalise":
      return sheet("Your focus", form("focus", select("What matters most?", "focus", ["Understand my spending", "Stay on top of bills", "Build my savings"], Math.max(0, ["spending", "bills", "saving"].indexOf(d.focus))), "Save"));
    case "NewAccount":
      return accountSheet("register");
    case "Headroom account":
      return accountAction("open");
    case "Cloud":
      return accountAction(i);
    case "DeleteAccount": {
      const cloud = window.headroomCloud;
      if (!cloud) return accountSheet();
      await cloud.ready;
      if (cloud.user()) return accountSheet("deleteAccount");
      return sheet(
        "Delete account",
        "<p>Sign in to the Headroom account you want to delete. You’ll confirm your identity before removing your account and cloud records.</p><p>If you haven’t created an account, your records are saved only on this phone.</p>" +
          btn("Headroom account", "Sign in", "primary") +
          btn("Close", "Cancel", "secondary"),
      );
    }
    case "Room": {
      const { cash, b, due, room } = spendingRoom(now.slice(0, 7));
      return sheet(
        "After bills",
        "<p>Through the end of " +
          monthName(now.slice(0, 7)) +
          "</p>" +
          moneyPair("All accounts", cash) +
          (b.total
            ? moneyPair("Budget left", b.left) +
              "<p>Starting with the lower of these amounts.</p>"
            : "") +
          moneyPair("Unpaid bills", -due) +
          pair(
            room < 0 ? "Shortfall" : "Remaining",
            "<b>" + fmt(Math.abs(room), true) + "</b>",
          ) +
          "<p>Includes overdue bills. Savings goals, debts and subscriptions are only covered if included in your budget or bills.</p>" +
          btn("Bills", "Review bills", "primary"),
      );
    }
    case "Reconcile":
      return sheet(
        "Check balance",
        form(
          "reconcile",
          "<p>Enter the current balance from your statement or count your cash.</p>" +
            '<label>Actual balance (N$)<input required name="v" type="number" step="0.01" min="-999999999" max="999999999"></label>',
          "Compare",
        ),
      );
    case "DismissAlert":
      return $(".billToast")?.remove();
    case "Alerts":
      $(".billToast")?.remove();
      return alertSheet();
    case "EnableBillNotifications":
      return setBillNotifications(true);
    case "DisableBillNotifications":
      return setBillNotifications(false);
    case "AddBill":
      return editBill();
    case "EditBill":
      return editBill(i);
    case "Bill":
      return billDetails(i);
    case "ToggleBill":
      return paymentSheet(+i);
    case "UndoPayment": {
      const b = d.bills[i].slice();
      if (b[5] && b[6]) d.tx = d.tx.filter((t) => t.id !== b[5]);
      b[3] = b[5] = b[6] = null;
      return updateBill(+i, b);
    }
    case "CalendarBill":
      return calendarBill(i);
    case "DeleteBill":
      return confirmAction(
        "Delete bill?",
        esc(d.bills[i][0]) + " will be removed from Headroom.",
        "DeleteBillNow:" + i,
      );
    case "DeleteBillNow":
      return updateBill(+i, null);
    case "New":
      return sheet(
        "Add transaction",
        menu([
          ["Expense", "ArrowUpRight", "Record a purchase"],
          ["Income", "ArrowDownLeft", "Record earnings"],
          ["Scan", "ScanLine", "Read a receipt"],
          ["Voice", "Mic", "Dictate an expense"],
          ["Transfer", "ArrowRightLeft", "Between accounts"],
          ["AddBill", "Calendar", "Set a due date and reminders"],
        ]),
      );
    case "QuickExpense":
      return go("Expense");
    case "Erase":
      return confirmAction(
        "Delete transaction?",
        esc(d.tx[i].n) + " · " + fmt(d.tx[i].v),
        "EraseNow:" + i,
      );
    case "EraseNow":
      if (!editable(d.tx[i])) return;
      d.tx.splice(+i, 1);
      break;
    case "Close":
      return dialog.close();
    case "Back":
      return history.back();
    case "Theme":
      localStorage.dark = localStorage.dark !== "0" ? "0" : "1";
      return render();
    case "Hide":
      hidden = !hidden;
      localStorage.hideBalance = hidden ? "1" : "0";
      return render();
    case "Choose":
      return sheet(
        "Balance",
        btn("Pick:-1", "Main balance", "secondary") +
          d.accounts
            .map(([n], j) => btn("Pick:" + j, esc(n), "secondary"))
            .join(""),
      );
    case "Pick":
      selected = -1;
      account = +i;
      dialog.close();
      return render();
    case "PhoneAlert":
      return togglePhoneAlert();
    case "Notifications":
      return alertSheet();
    case "Period":
      period = i;
      selected = -1;
      return render();
    case "Bar":
      selected = +i;
      return render();
    case "Month":
      return sheet(
        "Budget month",
        form("month", field("Month", "m", month, "month"), "View budget"),
      );
    case "Activity":
      return go("Transactions");
    case "Upload":
      return $("#file").click();
    case "Camera":
      return $("#camera").click();
    case "Again":
      feedback = null;
      clearScan();
      render();
      scrollTo(0, 0);
      return;
    case "Next":
    case "Previous": {
      const [first, last] = main.querySelectorAll("form section");
      if (
        a === "Next" &&
        (!first.querySelector("input").value.trim() ||
          ![...first.querySelectorAll("input")].every((el) =>
            el.reportValidity(),
          ))
      ) {
        first.querySelector("input").focus();
        return;
      }
      const next = a === "Next";
      const panel = main.querySelector(".setupPanel");
      panel.dataset.direction = next ? "forward" : "back";
      panel.dataset.step = next ? "2" : "1";
      const steps = panel.querySelectorAll(".setupProgress span");
      steps[next ? 0 : 1].removeAttribute("aria-current");
      steps[next ? 1 : 0].setAttribute("aria-current", "step");
      first.hidden = next;
      last.querySelector("[name=budget]").disabled = !next;
      last.hidden = !next;
      if (next && !$("#split").childElementCount) splitBudget();
      const heading = (next ? last : first).querySelector("h2");
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      scrollTo(0, 0);
      return;
    }
    case "Voice":
      return voiceEntry();
    case "VoiceEdit":
      return voiceEntry(dialog.querySelector("form").dataset.source);
    case "AIExplain":
      return explainAnswer(d.history.length - 1 - Number(i));
    case "AIVoice": {
      const f = dialog.querySelector("form");
      if (!f.reportValidity()) return;
      const transcript = f.elements.n.value.trim();
      if (!transcript) return;
      return requestAI(
        "voiceExpenseFlow",
        { transcript },
        transcript,
        ({ entries }) => {
          if (entries.length) return reviewExpenses(entries, transcript);
          voiceEntry(transcript);
          $("#voiceNote").textContent =
            "Check the amounts and use one price per expense.";
        },
        () => voiceEntry(transcript),
      );
    }
    case "Kind":
      page = i;
      history.replaceState({ n: i, i: "", mode }, "", "#" + i);
      main.dataset.page = i;
      main
        .querySelectorAll(".periods button")
        .forEach((b) => b.classList.toggle("chosen", b.textContent === i));
      $("fieldset").hidden = $("fieldset").disabled = i === "Income";
      return;
    case "Add":
      return sheet(
        "Add account",
        form(
          "add",
          field("Name", "n") +
            cash("Opening balance", "0") +
            select("Type", "k", ["Bank account", "Cash", "Savings"]),
        ),
      );
    case "Transfer":
      return sheet(
        "Record transfer",
        d.accounts.length > 1
          ? form(
              "transfer",
              acc(0) + acc(1, "to", "To") + cash("Amount") + dateField(),
            )
          : btn("Add", "Add a second account", "secondary"),
      );
    case "Opening":
      return sheet(
        "Edit account",
        form(
          "opening",
          field("Name", "n", d.accounts[arg][0]) +
            cash("Opening balance", d.accounts[arg][1] / 100),
        ),
      );
    case "Rename":
      return sheet("Edit profile", form("rename", field("Name", "n", d.name)));
    case "Lock":
      return sync.lock();
    case "Start":
      selected = -1;
      try {
        await load();
        localStorage.space = sync.active ? "locked" : mode;
      } catch {
        return recovery();
      }
      dialog.close();
      history.replaceState(null, "", location.pathname);
      page = "Home";
      arg = "";
      render();
      scrollTo(0, 0);
      return;
    case "Legal":
      return location.assign("/privacy.html");
    case "InstallHelp":
      return sheet("Add to Home Screen", "<p>On iPhone, open Headroom in Safari. Tap Share, choose Add to Home Screen, then tap Add.</p><p>On Android, open Chrome’s menu and choose Install app or Add to Home screen.</p><p>Use the same browser and sync your records first. An installed app may have separate storage.</p>");
    case "StorageInfo":
      return sheet("How data is saved", (sync.active
        ? "<p>Your records are encrypted with your passphrase before they sync. Keep the passphrase safe. Headroom can’t recover it.</p><p>Open your account to check sync or create a separate encrypted backup.</p>"
        : "<p>Your records are saved only in this browser, without encryption. Clearing site data or losing this phone can erase them.</p><p>Sign in and move your records to encrypted sync to use them on another phone.</p>") +
        btn("Headroom account", "Open account", "primary"));
    case "CheckUpdate": {
      sheet("App updates", '<p role="status">Checking for updates…</p>');
      const status = dialog.querySelector("[role=status]");
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg.update();
        status.textContent = reg.waiting || reg.installing
          ? "An update is available. Finish your edits, then close all Headroom windows and reopen the app."
          : "Headroom is up to date.";
      } catch {
        status.textContent = "Couldn’t check for updates. Check your connection and try again.";
      }
      return;
    }
    case "ExportInfo":
      return sheet("Download a copy", "<p>This file includes your financial records and conversation history. Anyone with the file can read it. Keep it somewhere private.</p><p>For a backup you can restore, use encrypted sync in your account.</p>" +
        btn("Export", "Download my records", "primary") + btn("Close", "Cancel", "secondary"));
    case "Export":
      let file = document.createElement("a");
      file.href = URL.createObjectURL(
        new Blob([JSON.stringify(d)], { type: "application/json" }),
      );
      file.download = "Headroom-" + mode + ".json";
      file.click();
      setTimeout(() => URL.revokeObjectURL(file.href), 60000);
      if (page === "Settings") dialog.close();
      return;
    case "Record":
      record = i;
      let [k, ic, l] = collections[page],
        x = d[k][i],
        numeric = ["projects", "goals"].includes(k);
      return sheet(
        page,
        form(
          "record",
          field("Name", "n", x?.[0]) +
            cash(
              k === "projects"
                ? "Revenue"
                : k === "goals"
                  ? "Reserved"
                  : "Amount",
              x ? x[1] / 100 : "",
            ) +
            (numeric
              ? cash(l, x ? x[2] / 100 : "", "z")
              : field(l, "z", x?.[2] || now, "date")),
        ) + (x ? btn("Remove", "Delete record", "secondary") : ""),
      );
    case "Remove":
      return confirmAction(
        "Delete record?",
        "This cannot be undone.",
        "Delete",
      );
    case "Delete":
      if (page === "Transaction") {
        if (!editable(d.tx[arg])) return;
        d.tx.splice(+arg, 1);
        if (!(await save())) return;
        dialog.close();
        history.back();
        return;
      }
      d[collections[page][0]].splice(+record, 1);
      break;
    case "Transaction":
      if (!editable(d.tx[i]))
        return sheet(
          d.tx[i].c === -2 ? "Transfer" : "Bill payment · Manage in Bills",
          "<p>" + esc(d.tx[i].n) + " · " + fmt(d.tx[i].v) + "</p>",
        );
      break;
    case "Accept":
      d.limits[month] = planDraft;
      if (!(await save())) return;
      dialog.close();
      return go("Budget");
    case "Ask":
      return ask(prompts[i]);
    case "ClearChat":
      return confirmAction(
        "Clear conversation?",
        "This removes the questions and answers for this profile on this device.",
        "ClearNow",
      );
    case "ClearNow":
      d.history = [];
      if (!(await save())) return;
      dialog.close();
      return render();
    default:
      dialog.close();
      return go(a, i);
  }
  if (a === "Transaction") return go(a, i);
  if (!(await save())) return;
  dialog.close();
  render();
}
document.onclick = (e) => {
  let el = e.target.closest("[data-a]");
  if (el) {
    navigator.vibrate?.(6);
    action(...el.dataset.a.split(":"));
  }
};
document.oninput = (e) => {
  if (e.target.closest(".expenseDraft")) return updateTotal();
  let t = e.target;
  if (t.id === "search" || t.id === "filter") {
    const filter = $("#filter").value,
      query = $("#search").value.trim().toLowerCase();
    $("section").innerHTML = rows(
      d.tx.filter(
        (x) =>
          (!filter || x.c === +filter) &&
          [x.n, x.date, names[x.c] || (x.c === -1 ? "Income" : "Transfer")]
            .join(" ")
            .toLowerCase()
            .includes(query),
      ),
    );
  }
  if (t.closest("#split")) updateSplit();
  if (t.name === "budget") splitBudget();
  if (["file", "camera"].includes(t.id) && t.files[0]) startScan(t.files[0]);
  if (page === "Allocate" && t.form) {
    if (t.type === "range")
      t.previousElementSibling.querySelector("input").value = t.value;
    else t.closest(".row").nextElementSibling.value = t.value;
    $("#total").textContent = fmt(
      sum([...main.querySelectorAll("input[type=number]")], (x) =>
        Math.round(+x.value * 100),
      ),
    );
  }
};
document.onsubmit = async (e) => {
  e.preventDefault();
  if (saving || !d || dialog.dataset.busy) return;
  if (e.target.dataset.form !== "cloud" &&
      (!headroomCloud.user() || (!canUseApp() && e.target.dataset.form !== "welcome"))) {
    render();
    return;
  }
  let f = e.target,
    o = Object.fromEntries(new FormData(f)),
    n = o.n?.trim(),
    v = Math.round(Number(o.v) * 100),
    a = +o.a,
    date = o.date;
  if (f.dataset.form === "welcome" && !f.querySelector("section").hidden)
    return action("Next");
  if (o.n !== undefined && !n) return alert("Enter a name.");
  switch (f.dataset.form) {
    case "cloud":
      return accountAction(o.operation, o);
    case "reconcile": {
      const tracked = balance(+arg),
        gap = v - tracked;
      return sheet(
        gap ? "Balance differs" : "Balances match",
        moneyPair("Headroom", tracked) +
          moneyPair("Actual", v) +
          (gap
            ? "<p>Your actual balance is " +
              fmt(Math.abs(gap), true) +
              (gap > 0 ? " higher" : " lower") +
              ". Check the opening balance and transactions before making changes.</p>"
            : "") +
          btn("Close", "Done", "primary"),
      );
    }
    case "payment":
      return payBill(+f.dataset.index, o);
    case "bill":
      return saveBill(f, n, v, date);
    case "ask":
      return ask(n);
    case "month":
      month = o.m;
      break;
    case "batch":
      return saveBatch(f, o);
    case "voice": {
      const entries = parseVoice(n);
      if (!entries) {
        $("#voiceNote").textContent =
          "Use digits and one amount per expense. Enter up to ten expenses.";
        return;
      }
      return reviewExpenses(entries, n);
    }
    case "entry":
      if (f.querySelector(".primary").disabled) return;
      if (!(v > 0 && v <= 99999999900))
        return alert("Enter a positive amount.");
      if (date > now)
        return alert(
          "Use today or an earlier date. Track future payments under Bills.",
        );
      let t = {
        n,
        v: o.c === undefined ? v : -v,
        c: o.c === undefined ? -1 : +o.c,
        a,
        date,
      };
      let old = balance(account),
        prior = d.tx[arg],
        priorBudget = budget(date.slice(0, 7)).used;
      if (
        page === "Scan" &&
        d.tx.some(
          (x) =>
            x.n.trim().toLowerCase() === n.toLowerCase() &&
            x.date === date &&
            x.v === -v &&
            x.a === a,
        ) &&
        !confirm(
          "This merchant, amount, account and date match an existing expense. Save another?",
        )
      )
        return;
      if (page === "Transaction") {
        if (!editable(prior)) return;
        t.id = prior.id;
        d.tx[arg] = t;
      } else d.tx.unshift(t);
      if (!(await save())) return;
      if (page === "Scan") {
        f.querySelector(".primary").disabled = true;
        return finishScan(t, old, priorBudget);
      }
      feedback = { old, t, priorBudget };
      f.querySelector("button.primary").disabled = true;
      return history.back();
    case "allocate":
      planDraft = names.map((_, i) => Math.round(+o["c" + i] * 100));
      return confirmAction(
        "Save budget?",
        month + " · " + fmt(sum(planDraft)) + " across six categories.",
        "Accept",
      );
    case "welcome":
      if (!f.querySelector("section").hidden) return action("Next");

      {
        let profile = mode === "personal" ? structuredClone(d) : blank();
        profile.onboardingComplete = true;
        profile.accountUid = headroomCloud.user().uid;
        profile.name = n;
        profile.accounts[0][1] = v;
        profile.focus = ["spending", "bills", "saving"].includes(o.focus) ? o.focus : "spending";
        if (o.goal?.trim()) {
          const target = Math.round(Number(o.target) * 100);
          if (!Number.isSafeInteger(target) || target <= 0)
            return alert("Enter an amount for your savings goal, or leave its name empty.");
          if (!profile.goals.some(goal => goal[0] === o.goal.trim()))
            profile.goals.push([o.goal.trim(), 0, target]);
        }
        if (+o.budget > 0) {
          const limits = updateSplit();
          if (sum(limits) > Math.round(+o.budget * 100))
            return alert(
              "Your categories exceed the budget. Lower a category or raise the limit.",
            );
          if (sum(limits) !== Math.round(+o.budget * 100))
            return alert(
              "Allocate the remaining amount or lower your monthly budget before saving.",
            );
          profile.limits[iso(new Date()).slice(0, 7)] = limits;
        }
        try {
          saving = true;
          if (sync.active) {
            snapshot = await sync.write(snapshot, profile);
            d = structuredClone(snapshot.data);
          } else {
            await records.write("personal", mode === "personal" ? snapshot : undefined, profile);
          }
          hasPersonal = true;
        } catch {
          return alert(
            "Couldn’t create profile. Check storage or reload if you already set up another tab.",
          );
        } finally {
          saving = false;
        }
      }
      await load();
      return go("Home");
    case "opening":
      d.accounts[arg][0] = n;
      d.accounts[arg][1] = v;
      break;
    case "focus":
      d.focus = ["spending", "bills", "saving"][Number(o.focus)] || "spending";
      break;
    case "rename":
      d.name = n;
      break;
    case "add":
      d.accounts.push([n, v, ["Bank account", "Cash", "Savings"][o.k]]);
      break;
    case "transfer":
      if (a === +o.to || !v || date > now)
        return alert(
          "Choose different accounts, a positive amount and a date through today.",
        );
      d.tx.unshift(
        { n: "To " + d.accounts[o.to][0], a, v: -v, c: -2, date },
        { n: "From " + d.accounts[a][0], a: +o.to, v, c: -2, date },
      );
      break;
    case "record":
      let k = collections[page][0],
        list = d[k],
        z = ["goals", "projects"].includes(k) ? Math.round(+o.z * 100) : o.z;
      if (k === "goals" && !z) return alert("Enter a target.");
      list[record ?? list.length] = [n, v, z];

      break;
  }
  if (!(await save())) return;
  dialog.close();
  render();
};
function offline() {
  $("aside").textContent = navigator.onLine ? "" : "Offline";
}
onoffline = ononline = offline;
offline();
start();
headroomCloud.observe(user => {
  if (!user && mode === "personal" && !sync.active) {
    mode = "welcome";
    snapshot = undefined;
    d = blank();
    clearScan();
    feedback = null;
    $(".saved")?.remove();
    dialog.close();
    render();
  }
});
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
