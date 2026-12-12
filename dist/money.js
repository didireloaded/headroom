// Questions are interpreted locally. Only ledger operations produce amounts.
const prompts = [
  "Where does my funding come from?",
  "Can I spend N$1,500 after bills?",
  "Where did my money go?",
  "How much can I spend per day?",
  "Compare spending with last month",
  "Which bills are due?",
];
let cancelQuestion,
  languageWorker,
  modelReady = false;
function interpret(q) {
  return new Promise((resolve) => {
    if (!languageWorker) languageWorker = new Worker("/ai/understand.js");
    const engine = languageWorker;
    function stop() {
      clearTimeout(timer);
      cancelQuestion = null;
      engine.terminate();
      if (languageWorker === engine) {
        languageWorker = null;
        modelReady = false;
      }
      resolve(null);
    }
    const timer = setTimeout(stop, 20000);
    cancelQuestion = stop;
    engine.onerror = stop;
    engine.onmessage = ({ data }) => {
      if (!data.matches) return stop();
      clearTimeout(timer);
      cancelQuestion = null;
      modelReady = true;
      const [[kind, score], [, next]] = data.matches;
      resolve(
        score > 0.51 && (score - next > 0.035 || score > 0.78) ? kind : "other",
      );
    };
    engine.postMessage({ q });
  });
}
const moneyDates = (q, day) => {
  const m = day.slice(0, 7),
    year = +m.slice(0, 4),
    last = shift(m + "-01", -1),
    monday = shift(day, -((new Date(day + "T12:00").getDay() + 6) % 7));
  if (/yesterday/.test(q)) return [shift(day, -1), shift(day, -1)];
  if (/today/.test(q)) return [day, day];
  const rolling = q.match(/(?:last|past) (\d{1,3}) days?/);
  if (rolling && +rolling[1]) return [shift(day, 1 - Number(rolling[1])), day];
  if (/last week|previous week/.test(q))
    return [shift(monday, -7), shift(monday, -1)];
  if (/this week/.test(q)) return [monday, day];
  if (/last month|previous month/.test(q))
    return [last.slice(0, 7) + "-01", last];
  if (/last year/.test(q)) return [year - 1 + "-01-01", year - 1 + "-12-31"];
  if (/this year/.test(q)) return [year + "-01-01", day];
  for (let i = 1; i <= 12; i++) {
    const name = monthName("2024-" + pad(i)).toLowerCase();
    if (
      new RegExp("\\b" + name + "\\b").test(q) &&
      !(name === "may" && q.startsWith("may i"))
    ) {
      const y = Number(q.match(/\b20\d\d\b/)?.[0] || year - (i > +m.slice(5)));
      const end = iso(new Date(y, i, 0));
      return [y + "-" + pad(i) + "-01", end > day ? day : end];
    }
  }
  if (/this month/.test(q)) return [m + "-01", day];
};
function moneyReply(question, semantic, previous) {
  const q = question.toLowerCase().replace(/[’]/g, "'").trim(),
    day = mode === "demo" ? now : iso(new Date()),
    m = day.slice(0, 7),
    b = budget(m);
  let ctx = {};
  const reply = (title, detail = "", rows = [], page = "") => [
    question,
    title,
    { detail, rows, page, ctx, day },
  ];
  const unsure = () =>
    reply(
      "What would you like to check?",
      "Try a balance, income source, merchant, budget, bill or savings goal. I can only use records in this profile.",
    );
  if (/^(hi|hello|hey|help)[!.? ]*$/.test(q))
    return reply(
      "What’s on your mind?",
      "Try “How much did I spend on transport?” Then ask “And last month?”",
    );
  if (
    /^(add|pay|send|delete|move|transfer|buy|invest)\b|\b(apply for|find funding|raise funds|loan application|stocks?|crypto|investment advice)\b/.test(
      q,
    )
  )
    return reply(
      "I can review your records only.",
      "I can’t arrange funding, move money or change your ledger. I can check what a purchase would leave in your budget.",
    );
  const words = (s) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const has = (s) =>
    words(s) && (" " + words(q) + " ").includes(" " + words(s) + " ");
  const cat = [
    /\b(housing|rent)\b/,
    /\b(food|coffee|dining|restaurants?|eating out)\b/,
    /\bgrocer(y|ies)\b/,
    /\bshopping\b/,
    /\b(transport|gas|fuel|taxi)\b/,
    /\b(entertainment|cinema)\b/,
  ].findIndex((r) => r.test(q));
  const goal = d.goals.find((x) => has(x[0])),
    accountId = d.accounts.findIndex(
      (x) => has(x[0]) && x[0].toLowerCase() !== "savings",
    );
  let merchant = d.tx
    .map((x) => x.n)
    .filter(
      (n) =>
        n.length >= 3 &&
        has(n) &&
        !names.some((c) => c.toLowerCase() === n.toLowerCase()),
    )
    .sort((a, b) => b.length - a.length)[0];
  if (
    cat >= 0 &&
    !/\bat\b/.test(q) &&
    merchant &&
    /^(fuel|rent|coffee|taxi|cinema)$/i.test(merchant)
  )
    merchant = "";
  const nextDays = q.match(/next (seven|\d{1,3}) days?/);
  const dateRange =
    nextDays && /bill|due/.test(q)
      ? [day, shift(day, nextDays[1] === "seven" ? 7 : +nextDays[1])]
      : moneyDates(q, day);
  const follow =
    /^(and |how about|what about|what if|instead|there|same |just )/.test(q) ||
    /^((this|last|previous) (month|week|year)|yesterday|today|n?\$?[\d,.]+)[? ]*$/.test(
      q,
    );
  const normalized = q.replace(/(\d)[, ](?=\d{3}\b)/g, "$1");
  const marked = [
    ...normalized.matchAll(/(?:n\$|nad|\$)\s*(\d+(?:\.\d{1,2})?)\s*(k)?\b/gi),
  ];
  const bare = normalized.match(
    /(?:afford|spend|buy|for|purchase|^)\s*(\d+(?:\.\d{1,2})?)\s*(k)?\s*[?.!]?$/,
  );
  const amount =
    marked.length === 1
      ? marked[0]
      : !marked.length &&
          !/\d.*\D+\d/.test(normalized.replace(/\.\d{1,2}\b/g, ""))
        ? bare
        : null;
  const price = amount
    ? Math.round(+amount[1] * (amount[2] ? 100000 : 100))
    : 0;
  let intent = semantic;
  if (/\b(next month|tomorrow|next year|last quarter|next week)\b/.test(q))
    return reply(
      "I can’t project that period.",
      "Ask about recorded transactions this month, last month or a named month instead.",
    );
  if (
    /^(how much|what).*(in my savings|savings account)/.test(q) &&
    !/spent|income|afford/.test(q)
  )
    intent = "balance";
  else if (
    /afford|can i (buy|purchase)|(?:can i spend|buying|spend|purchase).*\d/.test(
      q,
    ) &&
    !/(last|past) \d+ days/.test(q)
  )
    intent = "afford";
  else if (/per day|daily allowance|each day|a day|stretch.*month/.test(q))
    intent = "daily";
  else if (
    /compare|compared|versus|\bvs\b|more than last|less than last/.test(q)
  )
    intent = "compare";
  else if (/after bills|after my bills|after paying/.test(q)) intent = "afford";
  else if (/budget|limit|how much is left|left to spend/.test(q))
    intent = "budget";
  else if (
    /cash flow|net income|more than i earn|income (and|minus) expenses/.test(q)
  )
    intent = "net";
  else if (/subscriptions?|renewal/.test(q)) intent = "subscriptions";
  else if (/receivable|owes me|clients? owe|invoice/.test(q))
    intent = "receivables";
  else if (/debt|i owe|loans?/.test(q)) intent = "debts";
  else if (
    /bills?|payments? due|overdue|late payments?/.test(q) ||
    (d.bills.some((x) => has(x[0])) && /due|paid|late/.test(q))
  )
    intent = "bills";
  else if (/business|project|profit/.test(q)) intent = "projects";
  else if (goal || /savings? goals?|saved up|how close|progress.*sav/.test(q))
    intent = "goals";
  else if (
    /biggest (expense|purchase|transaction)|most expensive|largest (expense|purchase)/.test(
      q,
    )
  )
    intent = "largest";
  else if (/cut back|cut costs|spend less|save more|economi[sz]e/.test(q))
    intent = "cuts";
  else if (
    /\b(income|earned|earnings|funding|salary|paycheck)\b|came in|bring in|brought in|money come from|paid me|did i earn|did i make/.test(
      q,
    )
  )
    intent = "income";
  else if (/\b(stor(e|es)|merchant|vendor)\b/.test(q) && !merchant)
    intent = "merchant";
  else if (/\b(spend|spent|expenses|purchases|spending)\b|money go/.test(q))
    intent = "spending";
  else if (/balance|how much (money )?do i have|available funds/.test(q))
    intent = "balance";
  else if (follow && (cat >= 0 || merchant)) intent = "spending";
  else if (previous?.intent && follow) intent = previous.intent;
  else if (merchant || cat >= 0) intent = "spending";
  else if (accountId >= 0) intent = "balance";
  if (
    ["spending", "largest", "income"].includes(intent) &&
    !merchant &&
    cat < 0 &&
    accountId < 0 &&
    /\b(spent at|spend at|spent on|spend on|paid to|income from)\s+/.test(q)
  )
    return reply(
      "I couldn’t match that to your records.",
      "Try the merchant or category name shown in Transactions.",
      [],
      "Transactions",
    );
  if (
    intent === "spending" &&
    semantic === "cuts" &&
    /less|reduce|cut|save/.test(q)
  )
    intent = "cuts";
  if (!intent || intent === "other") return unsure();
  const inherit = follow && intent === previous?.intent;
  const acct =
    accountId >= 0 ? accountId : inherit ? (previous?.acct ?? -1) : -1;
  const scope = acct >= 0 ? d.accounts[acct]?.[0] : "All accounts";
  const [from, to] = dateRange ||
    (inherit && previous?.range) || [m + "-01", day];
  const category = merchant
    ? -1
    : cat >= 0
      ? cat
      : inherit
        ? (previous?.category ?? -1)
        : -1;
  const shop = merchant || (inherit && cat < 0 ? previous?.shop : "");
  ctx = { intent, acct, category, shop, range: [from, to] };
  const tx = d.tx.filter(
    (t) => t.date >= from && t.date <= to && (acct < 0 || t.a === acct),
  );
  const periodLabel = scope + " · " + from + (from === to ? "" : " to " + to);
  const entries = (arr) =>
    arr
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6)
      .map((t) => [t.n + " · " + t.date.slice(5), fmt(t.v)]);
  if (intent === "balance") {
    const i =
      acct < 0 && /savings/.test(q)
        ? d.accounts.findIndex((a) => a[2] === "Savings")
        : acct;
    if (i < 0 && /savings/.test(q))
      return reply(
        "No savings account recorded.",
        "You can add one under Accounts.",
        [],
        "Accounts",
      );
    ctx.acct = i;
    return reply(
      fmt(balance(i), true) + " tracked now",
      "Current balance from opening amounts and transactions. Transfers cancel across accounts.",
      d.accounts.flatMap((a, j) =>
        i < 0 || i === j ? [[a[0], fmt(balance(j), true)]] : [],
      ),
      "Accounts",
    );
  }
  if (["subscriptions", "bills", "debts", "receivables"].includes(intent)) {
    const title = {
      subscriptions: "Subscriptions",
      bills: "Bills",
      debts: "Debts",
      receivables: "Receivables",
    }[intent];
    let list = d[intent]
      .filter(
        (x) =>
          !dateRange ||
          (x[2] >= from && x[2] <= (q.includes("this month") ? m + "-31" : to)),
      )
      .sort((a, b) => a[2].localeCompare(b[2]));
    if (intent === "bills") {
      const paid = /\bpaid\b/.test(q) && !/not paid/.test(q);
      const named = d.bills.filter((b) => has(b[0]));
      list = list.filter(
        (b) => (!named.length || named.includes(b)) && Boolean(b[3]) === paid,
      );
      if (/overdue|late/.test(q)) list = list.filter((b) => b[2] < day);
      else if (/upcoming|coming up|next/.test(q))
        list = list.filter((b) => b[2] >= day);
      return reply(
        list.length
          ? fmt(sum(list, (b) => b[1])) +
              (paid ? " marked paid" : " outstanding")
          : "No matching " + (paid ? "paid" : "unpaid") + " bills",
        dateRange
          ? from + " to " + to
          : "Based on payment updates in Headroom.",
        list.map((b) => [
          b[0] + " · " + b[2] + " · " + billStatus(b, day).text,
          fmt(b[1]),
        ]),
        "Bills",
      );
    }
    if (/upcoming|coming up|next/.test(q))
      list = list.filter((x) => x[2] >= day);
    return reply(
      list.length
        ? fmt(sum(list, (x) => x[1])) + " in " + title.toLowerCase()
        : "No matching " + title.toLowerCase(),
      "Dates and amounts as entered. Check payment status separately.",
      list.map((x) => [x[0] + " · " + x[2], fmt(x[1])]),
      title,
    );
  }
  if (intent === "goals") {
    const list = goal ? [goal] : d.goals;
    return reply(
      list.length
        ? fmt(sum(list, (x) => Math.max(0, x[2] - x[1]))) +
            " to reach " +
            (goal ? goal[0] : "your goals")
        : "No goals tracked",
      "Reserved amounts are tracked separately from account balances.",
      list.map((x) => [x[0], fmt(x[1]) + " / " + fmt(x[2])]),
      "Savings goals",
    );
  }
  if (intent === "projects")
    return reply(
      d.projects.length
        ? fmt(sum(d.projects, (x) => x[1] - x[2])) + " project profit"
        : "No projects tracked",
      "Recorded revenue less project costs, across all projects.",
      d.projects.map((x) => [x[0], fmt(x[1] - x[2])]),
      "Business",
    );
  if (intent === "budget") {
    const plan = budget(from.slice(0, 7)),
      limit = category >= 0 ? plan.limits[category] : plan.total,
      used = category >= 0 ? plan.values[category] : plan.used;
    return reply(
      limit
        ? fmt(Math.abs(limit - used)) +
            (limit >= used ? " left" : " over budget")
        : "No limit set",
      (category >= 0 ? names[category] : "All categories") +
        " · " +
        from.slice(0, 7) +
        " · All accounts",
      [
        ["Budget", fmt(limit)],
        ["Spent", fmt(used)],
      ],
      "Budget",
    );
  }
  if (intent === "daily" || intent === "afford") {
    if (
      intent === "afford" &&
      (/\beach\b|\bper (item|ticket)|\d\s*[x×]|\d+\s+\w+\s+at\b/.test(q) ||
        marked.length > 1 ||
        (!price && /\d/.test(q)) ||
        /\d[.,]\d{3,}|\d[, ]\d{1,2}\b/.test(normalized))
    )
      return reply(
        "What is the total purchase price?",
        "Enter one total in N$ including all items.",
      );
    if (intent === "afford" && !price && !/after|left/.test(q))
      return reply(
        "How much would it cost?",
        "Enter a price in N$, for example “N$850”.",
      );
    if (price > 99999999900 || /\b(usd|zar|eur|gbp)\b/.test(q))
      return reply("Please use an amount in Namibian dollars.");
    const { cash, due, room } = spendingRoom(m, acct);
    const days =
      new Date(+m.slice(0, 4), +m.slice(5), 0).getDate() -
      Number(day.slice(-2)) +
      1;
    const daily = intent === "daily",
      left = room - (daily ? 0 : price);
    const title =
      left < 0
        ? fmt(-left) + " short under this plan"
        : daily
          ? fmt(Math.floor(left / days), true) + " per day"
          : price
            ? fmt(left) + " left after the purchase"
            : fmt(room) + " left after listed bills";
    return reply(
      title,
      scope +
        " · " +
        (daily ? days + " days including today. " : "") +
        "Reserves unpaid bills through month-end, including overdue bills. " +
        (b.total
          ? "Uses the lower of cash and remaining monthly budget. "
          : "No budget set. ") +
        "Savings, debts and subscriptions aren’t deducted separately.",
      [
        ["Balance", fmt(cash)],
        ...(b.total ? [["Monthly budget left", fmt(b.left)]] : []),
        ["Unpaid bills", fmt(-due)],
        ...(price && !daily ? [["Purchase", fmt(-price)]] : []),
      ],
      "Bills",
    );
  }
  if (intent === "net")
    return reply(
      fmt(income(tx) - spend(tx)) + " net cash flow",
      periodLabel + " · Transfers excluded.",
      [
        ["Income", fmt(income(tx))],
        ["Expenses", fmt(-spend(tx))],
      ],
      "Transactions",
    );
  if (intent === "compare") {
    const last = shift(m + "-01", -1).slice(0, 7),
      isIncome = /income|earned/.test(q),
      metric = isIncome ? income : spend;
    const totals = (k) =>
      metric(
        monthly(k).filter(
          (t) =>
            (acct < 0 || t.a === acct) && (category < 0 || t.c === category),
        ),
      );
    const a = totals(m),
      z = totals(last);
    return reply(
      fmt(Math.abs(a - z)) +
        (a === z ? " change" : a > z ? " more" : " less") +
        " in " +
        (isIncome ? "income" : "spending"),
      scope +
        " · " +
        (category >= 0 ? names[category] + " · " : "") +
        "Current month to date versus the full previous month.",
      [
        [m, fmt(a)],
        [last, fmt(z)],
      ],
      "Reports",
    );
  }
  if (!["income", "spending", "largest", "cuts", "merchant"].includes(intent))
    return unsure();
  const incoming = intent === "income";
  const list = tx.filter(
    (t) =>
      (incoming ? t.c === -1 : t.c >= 0) &&
      (!shop || t.n === shop) &&
      (incoming || category < 0 || t.c === category),
  );
  const label =
    periodLabel +
    (shop
      ? " · " + shop
      : category >= 0 && !incoming
        ? " · " + names[category]
        : "");
  if (!list.length)
    return reply(
      "No matching " + (incoming ? "income" : "expenses"),
      label,
      [],
      "Transactions",
    );
  if (intent === "largest") {
    const top = list.reduce((a, t) => (t.v < a.v ? t : a));
    return reply(
      top.n + " · " + fmt(-top.v),
      label,
      entries([top]),
      "Transactions",
    );
  }
  const grouped = new Map();
  for (let t of list) {
    let k = incoming || intent === "merchant" ? t.n : names[t.c];
    grouped.set(k, (grouped.get(k) || 0) + Math.abs(t.v));
  }
  const parts = [...grouped].sort((a, b) => b[1] - a[1]);
  if (intent === "merchant")
    return reply(
      parts[0][0] + " · " + fmt(parts[0][1]),
      label +
        " · Ranked by transaction description. These can include bills and rent.",
      parts.slice(0, 6).map(([k, v]) => [k, fmt(v)]),
      "Transactions",
    );
  if (intent === "cuts") {
    const flex = parts.filter(([n]) =>
      ["Shopping", "Food & Drink", "Entertainment"].includes(n),
    );
    if (!flex.length)
      return reply(
        "No discretionary purchases found",
        label,
        entries(list),
        "Transactions",
      );
    return reply(
      fmt(Math.round(sum(flex, (x) => x[1]) * 0.1)) + " potential savings",
      label + " · Example if you reduced these expenses by 10%.",
      flex.map(([k, v]) => [k, fmt(Math.round(v * 0.1))]),
      "Budget",
    );
  }
  return reply(
    fmt(incoming ? income(list) : spend(list)) +
      (incoming ? " received" : " spent"),
    label + " · " + list.length + " records. Transfers excluded.",
    shop || (category >= 0 && !incoming)
      ? entries(list)
      : parts.slice(0, 8).map(([k, v]) => [k, fmt(v)]),
    "Transactions",
  );
}
function message([question, title, meta], index = d.history.length - 1) {
  return (
    "<article class=turn><div class=question>" +
    esc(question) +
    "</div><div class=reply>" +
    icon("Sparkle") +
    "<h2>" +
    esc(title) +
    "</h2>" +
    (meta
      ? "<p>" +
        esc(meta.detail) +
        "</p>" +
        (meta.rows || [])
          .map(([k, v]) =>
            pair("<span>" + esc(k) + "</span>", "<b>" + esc(v) + "</b>"),
          )
          .join("") +
        (canAssist() && meta.rows?.length
          ? btn("AIExplain:" + index, "Explain with Gemini", "link")
          : "") +
        (meta.source
          ? "<small>" + esc(meta.day) + " · " + esc(meta.source) + "</small>"
          : "") +
        (meta.page
          ? btn(
              meta.page,
              "Open " + esc(meta.page) + icon("ChevronRight"),
              "link",
            )
          : "")
      : "") +
    "</div></article>"
  );
}
function chatView() {
  return (
    head(
      "Ask Headroom",
      d.history.length
        ? circle("ClearChat", "Trash2", "Clear conversation")
        : "",
    ) +
    "<div class=chatInfo>" +
    (mode === "demo" ? "Demo" : "Personal") +
    " · On this device · " +
    (mode === "demo" ? now : iso(new Date())) +
    "</div>" +
    "<section class=conversation aria-live=polite>" +
    (d.history.length
      ? d.history.slice().reverse().map(message).join("")
      : "<div class=greet><span>" +
        icon("Sparkle") +
        "</span><h1>Let’s talk money.</h1><p>Ask about income, bills or a purchase you’re considering. Answers use your recorded figures. The first question loads a 33 MB language model.</p></div>") +
    "</section>" +
    "<div class=asks>" +
    prompts
      .slice(0, d.history.length ? 6 : 4)
      .map((q, i) => btn("Ask:" + i, q))
      .join("") +
    "</div>" +
    '<form data-form=ask class=composer><input autocomplete=off maxlength=220 required aria-label="Ask about your money" name=n placeholder="Ask about your money…" enterkeyhint=send><button aria-label="Send question">' +
    icon("Send") +
    "</button></form>"
  );
}
async function ask(q) {
  const area = $(".conversation"),
    form = $(".composer"),
    profile = d;
  if (!area || form.inert) return;
  form.inert = true;
  main.querySelector(".asks").inert = true;
  form.reset();
  area.querySelector(".greet")?.remove();
  const pending = document.createElement("div");
  pending.innerHTML =
    "<div class=question>" +
    esc(q) +
    "</div><p role=status>" +
    (modelReady
      ? "Checking your records…"
      : "Reading your question on this device…") +
    "</p>";
  area.append(pending);
  area.scrollTop = area.scrollHeight;
  let kind = null;
  try {
    kind = await interpret(q);
  } catch {}
  if (!area.isConnected || profile !== d) return;
  const item = moneyReply(q, kind, d.history[0]?.[2]?.ctx);
  item[2].source = kind ? "On-device model" : "Local calculations";
  d.history.unshift(item);
  if (!(await save())) {
    render();
    const input = $(".composer input");
    if (input) input.value = q;
    return;
  }
  pending.outerHTML = message(item);
  form.inert = false;
  main.querySelector(".asks").inert = false;
  area.scrollTop = area.scrollHeight;
  if (!$("[data-a=ClearChat]"))
    main
      .querySelector("header")
      .insertAdjacentHTML(
        "beforeend",
        circle("ClearChat", "Trash2", "Clear conversation"),
      );
}
