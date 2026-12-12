// The cloud helper is only available in configured builds for an unlocked owner.
function canAssist() {
  return !!(sync.active && mode === "personal" && window.headroomCloud?.assist);
}
function voiceEntry(value = "") {
  sheet(
    "Voice entry",
    "<p>Use your keyboard microphone or type expenses. Separate purchases with commas or “and”.</p>" +
      form(
        "voice",
        field(
          "Expenses",
          "n",
          value,
          "text",
          'maxlength=500 placeholder="Taxi 50, groceries 240"',
        ) + "<p role=status id=voiceNote></p>",
        "Review expenses",
      ) +
      (canAssist() ? btn("AIVoice", "Review with Gemini", "secondary") : ""),
  );
}
function parseVoice(text) {
  // Accept one amount per expense. Keep ambiguous dates, counts and repayments out of the ledger.
  const entries = text.split(/\s*(?:;|,(?!\d)|\band\b)\s*/i);
  if (entries.length > 10) return null;
  const parsed = [];
  for (const part of entries) {
    const clean = part
      .trim()
      .replace(/[.!]$/, "")
      .replace(/\b(?:nad|n\$)\s*(?=\d)/gi, "");
    const match = clean.match(
      /^(?:(\d{1,9}(?:[.,]\d{1,2})?)\s+([^\d]+)|([^\d]+?)\s+(\d{1,9}(?:[.,]\d{1,2})?))$/,
    );
    if (!match) return null;
    const label = (match[2] || match[3]).trim(),
      amount = (match[1] || match[4]).replace(",", ".");
    if (
      !/[\p{L}]/u.test(label) ||
      label.length > 70 ||
      /[-+.,]$|\b(transfer|repaid|paid back|repayment|salary|income|refund|yesterday|tomorrow|each|borrowed|lent|minus|negative)\b/i.test(
        label,
      ) ||
      +amount <= 0
    )
      return null;
    const category = [
      /rent|housing/i,
      /coffee|cafe|restaurant|pizza|burger|lunch/i,
      /spar|grocer|checkers|woolworth/i,
      /clothing|fashion/i,
      /fuel|taxi|petrol|bus/i,
      /cinema|theatre/i,
    ].findIndex((r) => r.test(label));
    parsed.push({ label, amount, category });
  }
  return parsed;
}
function reviewExpenses(entries, source) {
  if (!entries?.length || entries.length > 10) return voiceEntry(source);
  sheet(
    "Review expenses",
    "<p>" +
      esc(source) +
      "</p>" +
      form(
        "batch",
        '<div id="batchTotal" aria-live="polite"></div>' +
          entries
            .map(
              ({ label, amount, category }, i) =>
                "<section class=expenseDraft>" +
                field(
                  "Description",
                  "label" + i,
                  label,
                  "text",
                  "maxlength=70",
                ) +
                "<div>" +
                cash(
                  "Amount (N$)",
                  String(amount).replace(",", "."),
                  "amount" + i,
                ) +
                "<label>Category<select name=category" +
                i +
                ' required><option value="">Choose</option>' +
                names
                  .map(
                    (name, k) =>
                      '<option value="' +
                      k +
                      '" ' +
                      (category === k ? "selected" : "") +
                      ">" +
                      esc(name) +
                      "</option>",
                  )
                  .join("") +
                "</select></label></div></section>",
            )
            .join("") +
          acc() +
          dateField(),
        "Save " +
          entries.length +
          (entries.length === 1 ? " expense" : " expenses"),
      ) +
      btn("VoiceEdit", "Edit transcript", "link"),
  );
  dialog.scrollTop = 0;
  dialog.querySelector("form").dataset.source = source;
  updateTotal();
}
function updateTotal() {
  const values = [
    ...dialog.querySelectorAll(".expenseDraft input[type=number]"),
  ];
  $("#batchTotal").innerHTML = moneyPair(
    values.length === 1 ? "Total" : values.length + " expenses",
    sum(values, (x) => Math.round(Number(x.value) * 100)),
  );
}
async function saveBatch(f, o) {
  const a = Number(o.a);
  if (!d.accounts[a] || !o.date || o.date > now || shift(o.date, 0) !== o.date)
    return alert("Choose an account and a date through today.");
  const entries = [...f.querySelectorAll(".expenseDraft")].map((_, i) => ({
    n: o["label" + i].trim(),
    v: -Math.round(Number(o["amount" + i]) * 100),
    c: Number(o["category" + i]),
    a,
    date: o.date,
  }));
  if (
    !entries.length ||
    entries.length > 10 ||
    entries.some(
      (t) =>
        !t.n ||
        !Number.isSafeInteger(t.v) ||
        t.v >= 0 ||
        t.v < -99999999900 ||
        !names[t.c],
    )
  )
    return alert("Check each description, category and amount.");
  if (
    entries.some((x, i) =>
      [...d.tx, ...entries.slice(0, i)].some(
        (t) =>
          x.n.toLowerCase() === t.n.toLowerCase() &&
          x.v === t.v &&
          x.a === t.a &&
          x.date === t.date,
      ),
    ) &&
    !confirm("A matching expense already exists. Save the whole group anyway?")
  )
    return;
  d.tx.unshift(...entries);
  if (!(await save())) return;
  dialog.close();
  render();
}
function requestAI(flow, input, preview, complete, cancel) {
  if (!canAssist()) return;
  const profile = d,
    uid = headroomCloud.user()?.uid;
  sheet(
    "Send to Gemini?",
    "<p>Google will process the text below for this request. Your full tracker, photos and audio stay out of the request.</p><pre class=aiPreview>" +
      esc(preview) +
      "</pre><p role=status></p><button type=button class=primary>Send once</button><button type=button class=secondary>Cancel</button>",
  );
  const send = dialog.querySelector(".primary"),
    back = dialog.querySelector(".secondary"),
    status = dialog.querySelector("[role=status]");
  back.onclick = () => {
    dialog.close();
    cancel?.();
  };
  send.onclick = async () => {
    if (!canAssist() || profile !== d || headroomCloud.user()?.uid !== uid)
      return dialog.close();
    send.disabled = true;
    status.textContent = "Checking…";
    try {
      const result = await headroomCloud.assist(flow, input);
      if (
        !dialog.open ||
        !send.isConnected ||
        profile !== d ||
        headroomCloud.user()?.uid !== uid
      )
        return;
      complete(result);
    } catch {
      if (!send.isConnected) return;
      status.textContent =
        "Gemini is unavailable. Your records haven’t changed.";
      send.disabled = false;
    }
  };
}
function explainAnswer(index) {
  const [question, result, meta] = d.history[index];
  const input = {
    question,
    result,
    scope: meta.detail || "",
    rows: (meta.rows || []).slice(0, 12),
  };
  const flow = ["afford", "daily"].includes(meta.ctx?.intent)
    ? "affordabilityFlow"
    : ["spending", "compare", "cuts", "largest", "merchant"].includes(
          meta.ctx?.intent,
        )
      ? "spendingInsightsFlow"
      : "financialAssistantFlow";
  requestAI(
    flow,
    input,
    [
      question,
      result,
      input.scope,
      ...input.rows.map((row) => row.join(" · ")),
    ].join("\n"),
    ({ explanation, evidence }) => {
      sheet(
        "Gemini explanation",
        "<p>" +
          esc(explanation) +
          "</p><h3>" +
          esc(result) +
          "</h3>" +
          evidence
            .map((i) =>
              pair(
                "<span>" + esc(input.rows[i][0]) + "</span>",
                "<b>" + esc(input.rows[i][1]) + "</b>",
              ),
            )
            .join("") +
          "<p>Check the original calculation before acting.</p>",
      );
    },
  );
}
function receiptAssist(f, raw) {
  if (!canAssist() || sampleScan) return;
  const lines = raw
    .map((l) => l.trim())
    .filter(
      (l) =>
        l && l.length <= 160 && !/card|account|phone|address|\d{7,}/i.test(l),
    )
    .slice(0, 80);
  if (!lines.length) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary";
  button.textContent = "Check receipt with Gemini";
  f.prepend(button);
  button.onclick = () =>
    requestAI(
      "receiptAnalysisFlow",
      { lines },
      lines.join("\n"),
      ({ merchant, total, items, category }) => {
        if (!f.isConnected) return dialog.close();
        const line = lines[total] || "",
          amount = line.match(/\d+(?:[.,]\d{2})\b/g);
        const value =
          amount?.length === 1 && !/\d[ ,]\d{3}|[-−]/.test(line)
            ? amount[0].replace(",", ".")
            : "";
        const store = lines[merchant]?.slice(0, 70);
        sheet(
          "Receipt suggestions",
          "<p>" +
            esc(store || "Check merchant") +
            "</p><p>" +
            esc(value ? "N$" + value : "Check total manually") +
            "</p><p>" +
            esc(names[category] || "Check category") +
            "</p>" +
            items.map((i) => "<p>" + esc(lines[i]) + "</p>").join("") +
            "<button type=button class=primary>Apply to draft</button>",
        );
        dialog.querySelector(".primary").onclick = () => {
          if (store) f.elements.n.value = store;
          if (value) f.elements.v.value = value;
          if (names[category]) f.elements.c.value = category;
          dialog.close();
        };
      },
    );
}
