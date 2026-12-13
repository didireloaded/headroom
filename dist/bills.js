// Existing bill tuples keep the first three fields. Paid date and calendar UID are optional.
const billDay = () => iso(new Date());
const billDate = (day) =>
  new Date(day + "T12:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const reminderDays = [7, 2];
function billStatus(b, day = billDay()) {
  const days = (Date.parse(b[2]) - Date.parse(day)) / 86400000;
  if (b[3]) return { kind: "paid", text: "Marked paid " + billDate(b[3]) };
  if (days < 0)
    return {
      kind: "late",
      text: "Overdue · " + -days + (days === -1 ? " day" : " days") + " late",
    };
  if (!days) return { kind: "urgent", text: "Due today" };
  if (days <= 7)
    return {
      kind: days <= 2 ? "urgent" : "soon",
      text: days === 1 ? "Due tomorrow" : "Due in " + days + " days",
    };
  return { kind: "later", text: "Upcoming" };
}
function billList() {
  return d.bills
    .map((b, i) => ({ b, i, ...billStatus(b) }))
    .sort((a, b) => a.b[2].localeCompare(b.b[2]));
}
function billAlerts() {
  return billList().filter((x) => ["late", "urgent", "soon"].includes(x.kind));
}
function billNotice() {
  const alerts = billAlerts(),
    first = alerts[0];
  if (!first)
    return row(
      "Bills",
      "Calendar",
      "Bills",
      d.bills.some((b) => !b[3])
        ? "Nothing due in the next 7 days"
        : "Add a payment reminder",
    );
  return btn(
    "Bills",
    icon("Bell") +
      "<span class=grow>" +
      esc(first.b[0]) +
      "<small>" +
      first.text +
      (alerts.length > 1 ? " · " + (alerts.length - 1) + " more" : "") +
      "</small></span>" +
      (hidden ? "" : fmt(first.b[1])) +
      icon("ChevronRight"),
    "billNotice " + first.kind,
  );
}
function billRow({ b, i, kind, text }) {
  return btn(
    "Bill:" + i,
    tile(kind === "paid" ? "Check" : "Calendar") +
      "<span class=grow>" +
      esc(b[0]) +
      "<small>" +
      billDate(b[2]) +
      '</small><small class="status ' +
      kind +
      '">' +
      text +
      "</small></span><b>" +
      fmt(b[1]) +
      "</b>" +
      icon("ChevronRight"),
    "line",
  );
}
function billsView() {
  const all = billList(),
    pending = all.filter((x) => !x.b[3]),
    paid = all.filter((x) => x.b[3]),
    late = pending.filter((x) => x.kind === "late");
  const day = billDay(),
    m = day.slice(0, 7),
    start = new Date(m + "-01T12:00"),
    days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const calendar =
    "<details class=billCalendar><summary>" +
    monthName(m) +
    " " +
    m.slice(0, 4) +
    " calendar</summary><div class=calendar>" +
    [..."MTWTFSS"].map((x) => "<span>" + x + "</span>").join("") +
    "<i></i>".repeat((start.getDay() + 6) % 7) +
    Array.from({ length: days }, (_, i) => {
      const key = m + "-" + pad(i + 1);
      return (
        '<span class="' +
        (key === day ? "today " : "") +
        (pending.some((x) => x.b[2] === key) ? "due" : "") +
        '">' +
        (i + 1) +
        "</span>"
      );
    }).join("") +
    "</div></details>";
  return (
    head("Bills", circle("AddBill", "Plus", "Add bill")) +
    hero(
      "Outstanding",
      sum(pending, (x) => x.b[1]),
      pending.length + " unpaid · " + late.length + " overdue",
    ) +
    btn(
      "Alerts",
      icon("Bell") +
        "<span class=grow>Bill reminders<small>7 days and 2 days before each due date</small></span>" +
        icon("ChevronRight"),
      "billNotice",
    ) +
    (pending.length
      ? [
          ["Overdue", late],
          [
            "Due soon",
            pending.filter((x) => ["urgent", "soon"].includes(x.kind)),
          ],
          ["Upcoming", pending.filter((x) => x.kind === "later")],
        ]
          .map(([label, list]) =>
            list.length
              ? "<h2 class=billHeading>" +
                label +
                "</h2>" +
                list.map(billRow).join("")
              : "",
          )
          .join("")
      : "<p>No outstanding bills.</p>") +
    btn("AddBill", "Add bill", "primary") +
    calendar +
    (paid.length
      ? "<h2 class=billHeading>Paid</h2>" + paid.reverse().map(billRow).join("")
      : "")
  );
}
function scheduleText(date) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return "Choose a due date.";
  const dates = reminderDays
    .map((n) => shift(date, -n))
    .filter((x) => x >= billDay());
  return (
    (dates.length
      ? "Reminders on " + dates.map(billDate).join(" and ") + "."
      : "Both advance reminder dates have passed.") +
    " If unconfirmed, overdue from " +
    billDate(shift(date, 1)) +
    "."
  );
}
function editBill(i) {
  const b = d.bills[i],
    date = b?.[2] || shift(billDay(), 7);
  sheet(
    b ? "Edit bill" : "Add bill",
    form(
      "bill",
      field(
        "Bill name",
        "n",
        b?.[0] || "",
        "text",
        'maxlength=60 placeholder="Name your bill"',
      ) +
        cash("Amount (N$)", b ? b[1] / 100 : "") +
        field(
          "Due date",
          "date",
          date,
          "date",
          'min="1900-01-01" max="9998-12-31"',
        ) +
        "<p id=schedule role=status></p>",
      "Save bill",
    ),
  );
  dialog.querySelector("form").dataset.index = i ?? "";
  const input = dialog.querySelector("[name=date]");
  input.oninput = () =>
    ($("#schedule").textContent = scheduleText(input.value));
  input.oninput();
}
function billDetails(i) {
  const b = d.bills[i],
    status = billStatus(b);
  sheet(
    esc(b[0]),
    "<h3>" +
      fmt(b[1], true) +
      "</h3><p>Due " +
      billDate(b[2]) +
      '</p><p class="status ' +
      status.kind +
      '">' +
      status.text +
      "</p>" +
      (b[3] ? "" : "<p>" + scheduleText(b[2]) + "</p>") +
      btn("ToggleBill:" + i, b[3] ? "Mark unpaid" : "Mark paid", "primary") +
      (b[5]
        ? "<p>Linked to a recorded expense.</p>"
        : b[3]
          ? "<p>Earlier payment status only. Check your transactions.</p>"
          : "") +
      (!b[3] && b[2] > billDay()
        ? btn("CalendarBill:" + i, "Add phone calendar reminders", "secondary")
        : "") +
      pair(
        b[5] ? "" : btn("EditBill:" + i, "Edit bill", "link"),
        btn("DeleteBill:" + i, "Delete bill", "link"),
      ),
  );
}
async function updateBill(i, next) {
  if (next) d.bills[i] = next;
  else d.bills.splice(i, 1);
  if (!(await save())) {
    return false;
  }
  dialog.close();
  render();
  return true;
}
async function saveBill(f, n, v, date) {
  if (!Number.isSafeInteger(v) || v <= 0)
    return alert("Enter a positive amount.");
  const i = f.dataset.index === "" ? d.bills.length : +f.dataset.index,
    b = d.bills[i];
  if (
    await updateBill(i, [
      n,
      v,
      date,
      b?.[3] || null,
      b?.[4] || crypto.randomUUID(),
    ])
  )
    billDetails(i);
}
async function setBillNotifications(enable) {
  const reminders = headroomCloud.reminders;
  if (!reminders || !sync.active || dialog.dataset.busy) return;
  dialog.dataset.busy = "true";
  const notice = dialog.querySelector("[data-reminder-status]");
  notice.textContent = enable
    ? "Turning on reminders…"
    : "Turning off reminders…";
  try {
    if (enable) {
      await reminders.enable();
      await sync.refreshReminders();
    } else {
      await reminders.disable();
    }
    if (notice.isConnected && dialog.open) alertSheet();
  } catch {
    notice.textContent =
      "Couldn’t update reminders. Check notification permission and try again.";
  } finally {
    delete dialog.dataset.busy;
  }
}
function phoneAlertsOn() {
  return localStorage.phoneAlerts === "1" && globalThis.Notification?.permission === "granted";
}
async function showPhoneAlert(body) {
  const worker = await navigator.serviceWorker.getRegistration();
  if (!worker?.active) throw Error("unavailable");
  await worker.showNotification("Headroom", {
    body, icon: "/192.png", tag: "headroom-bill-local",
  });
}
async function togglePhoneAlert() {
  if (dialog.dataset.busy) return;
  const status = dialog.querySelector("[data-phone-status]");
  dialog.dataset.busy = "true";
  try {
    if (phoneAlertsOn()) {
      localStorage.removeItem("phoneAlerts");
    } else {
      if (await Notification.requestPermission() !== "granted") {
        status.textContent = "Notifications are off. Allow them in your browser or phone settings to try again.";
        return;
      }
      await showPhoneAlert("Alerts are on while Headroom is open.");
      localStorage.phoneAlerts = "1";
    }
    if (dialog.open && status.isConnected) alertSheet();
  } catch {
    status.textContent = "Couldn’t show a notification. Check permission and reopen Headroom.";
  } finally {
    delete dialog.dataset.busy;
  }
}
function alertSheet() {
  const alerts = billAlerts();
  const reminders = sync.active && headroomCloud.reminders;
  const enabled = reminders && reminders.enabled();
  const notificationControls = !reminders
    ? ("Notification" in window && "serviceWorker" in navigator
      ? "<p>Get a phone alert while Headroom is open. Bill names and amounts stay private.</p>" +
        btn("PhoneAlert", phoneAlertsOn() ? "Turn off phone alerts" : "Turn on phone alerts", "secondary") +
        '<p data-phone-status role="status"></p>'
      : "<p>For phone alerts on iPhone, add Headroom to your Home Screen in Safari and open it from there.</p>")
    : "<p>To schedule notifications, Headroom shares unpaid bill due dates with its server. Notifications show no names or amounts.</p>" +
      btn(
        enabled ? "DisableBillNotifications" : "EnableBillNotifications",
        enabled
          ? "Turn off phone notifications"
          : "Turn on phone notifications",
        "secondary",
      ) +
      '<p data-reminder-status role="status"></p>';
  sheet(
    "Bill reminders",
    (alerts.length
      ? alerts.map(billRow).join("")
      : "<p>No overdue bills or payments due in the next 7 days.</p>") +
      "<p>Headroom checks for bills due in 7 days and again in 2 days. Unpaid bills become overdue the day after their due date.</p><p>For alerts when Headroom is closed, open a bill and add its reminders to your phone calendar.</p>" +
      notificationControls +
      btn("Bills", "View bills", "primary"),
  );
}
async function calendarBill(i) {
  const b = d.bills[i];
  if (!b[4]) {
    b[4] = crypto.randomUUID();
    if (!(await save())) {
      b.pop();
      return;
    }
  }
  const alarm = (n) => [
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    "TRIGGER:-P" + n + "D",
    "DESCRIPTION:Bill due in " + n + " days",
    "END:VALARM",
  ];
  const title = b[0]
    .replace(/[\\;,]/g, (c) => "\\" + c)
    .replace(/[\r\n]/g, " ");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Headroom//Bills//EN",
    "BEGIN:VEVENT",
    "UID:" + b[4] + "@headroom",
    "DTSTAMP:" +
      new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) +
      "Z",
    "DTSTART:" + b[2].replaceAll("-", "") + "T090000",
    "DURATION:PT15M",
    "SUMMARY:" + title + " due",
    "DESCRIPTION:Update your payment status in Headroom.",
    ...reminderDays.flatMap(alarm),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const blob = new Blob([lines.join("\r\n") + "\r\n"], {
    type: "text/calendar;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  sheet(
    "Phone calendar",
    "<p>Import this event for " +
      billDate(b[2]) +
      ' at 09:00 local time. It includes the bill name and two alerts, 7 and 2 days before. Check both alerts after import.</p><p>Calendar entries are separate. If you edit, delete or pay early, update the event in your calendar too.</p><a class="primary calendarLink" download="Headroom-bill.ics" href="' +
      url +
      '">Download calendar event</a>',
  );
  setTimeout(() => URL.revokeObjectURL(url), 300000);
}
function refreshBillDay() {
  if (typeof d === "undefined" || !d || mode !== "personal" || document.hidden || dialog.open) return;
  if (billDay() === now) return remindBills();
  if (month === now.slice(0, 7)) month = billDay().slice(0, 7);
  now = billDay();
  if (["Home", "Bills", "Profile"].includes(page)) render();
}
document.addEventListener("visibilitychange", refreshBillDay);
window.addEventListener("pageshow", refreshBillDay);
setInterval(refreshBillDay, 30000);
// Show each reminder stage once, even if the app was closed on the exact date.
function remindBills() {
  if (mode !== "personal" || document.hidden || dialog.open) return;
  const alerts = billAlerts();
  const day = billDay();
  const key =
    "headroom-bill-alerts" +
    (sync.active ? ":" + headroomCloud.user().uid : "");
  let seen = [];
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(value)) seen = value;
  } catch {}
  const due = alerts.map(({ b }) => {
    const days = (Date.parse(b[2]) - Date.parse(day)) / 86400000;
    const stage =
      days < 0 ? "late" : days === 0 ? "today" : days <= 2 ? "two" : "week";
    return [b[4] || b[0], b[2], stage].join("|");
  });
  const fresh = alerts.filter((_, i) => !seen.includes(due[i]));
  const previous = $(".billToast");
  if (!fresh.length) {
    if (!due.length && seen.length) localStorage.removeItem(key);
    if (previous && previous.dataset.ids !== JSON.stringify(due))
      previous.remove();
    return;
  }
  if (
    !["Home", "Bills", "Profile", "Budget", "Insights", "Accounts"].includes(
      page,
    )
  )
    return;
  previous?.remove();
  const toast = document.createElement("div");
  toast.className = "billToast";
  toast.role = "status";
  toast.dataset.ids = JSON.stringify(due);
  const first = fresh[0];
  toast.innerHTML =
    btn(
      "Alerts",
      icon("Bell") +
        "<span>" +
        esc(first.b[0]) +
        " · " +
        first.text +
        (fresh.length > 1 ? " + " + (fresh.length - 1) + " more" : "") +
        "</span>",
    ) + circle("DismissAlert", "X", "Dismiss reminder");
  document.body.append(toast);
  if (phoneAlertsOn() && !(sync.active && headroomCloud.reminders))
    showPhoneAlert("Open Headroom to review your bills.").catch(() => {});
  try {
    localStorage.setItem(key, toast.dataset.ids);
  } catch {}
  setTimeout(() => toast.remove(), 8500);
}

function paymentSheet(i) {
  const b = d.bills[i];
  if (b[3])
    return confirmAction(
      "Mark unpaid?",
      b[6]
        ? "This reverses the expense recorded with this payment."
        : "Existing transactions will stay in your accounts.",
      "UndoPayment:" + i,
    );
  const matches = d.tx.filter((t) => editable(t) && t.c >= 0 && t.v === -b[1]);
  const choices = matches
    .map(
      (t) =>
        `<option value="${esc(t.id)}">${esc(t.n)} · ${t.date} · ${esc(d.accounts[t.a][0])}</option>`,
    )
    .join("");
  sheet(
    "Record " + fmt(b[1], true),
    form(
      "payment",
      (choices
        ? '<label>Payment<select name="link" required><option value="">Choose a payment</option>' +
          choices +
          '<option value="new">Record a new expense</option></select></label>'
        : "") +
        '<div class="paymentFields">' +
        acc() +
        '<label>Category<select name="c" required><option value="">Choose a category</option>' +
        names
          .map((n, i) => '<option value="' + i + '">' + esc(n) + "</option>")
          .join("") +
        "</select></label>" +
        dateField(billDay()) +
        "</div>",
      "Confirm payment",
    ),
  );
  const f = dialog.querySelector("form");
  f.dataset.index = i;
  if (choices) {
    const link = f.elements.link;
    link.onchange = () => {
      const fields = f.querySelector(".paymentFields");
      fields.hidden = link.value !== "new";
      fields
        .querySelectorAll("select,input")
        .forEach((el) => (el.disabled = fields.hidden));
    };
    link.onchange();
  }
}
function payBill(i, o) {
  const b = d.bills[i].slice();
  if (b[3]) return;
  const create = !o.link || o.link === "new";
  let t;
  if (create) {
    if (!o.date || o.date > billDay())
      return alert("Choose today or an earlier date.");
    t = {
      id: crypto.randomUUID(),
      n: b[0],
      a: +o.a,
      c: +o.c,
      date: o.date,
      v: -b[1],
    };
    d.tx.unshift(t);
  } else {
    t = d.tx.find((t) => t.id === o.link);
    if (!editable(t) || t.v !== -b[1] || t.c < 0)
      return alert("Choose an available matching expense.");
  }
  b[3] = t.date;
  b[5] = t.id;
  b[6] = create;
  return updateBill(i, b);
}
