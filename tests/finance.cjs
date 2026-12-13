// Run against a local static server with Playwright and Chrome installed.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { preparePage, register } = require("./session.cjs");
const url = process.env.TEST_URL || "http://127.0.0.1:8191";
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    context.setDefaultTimeout(5000);
    const p = await context.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const click = (key, target = p) =>
      target
        .locator('[data-a="' + key + '"]')
        .first()
        .click();
    const idle = () => p.waitForFunction(() => !saving && !!d);
    await preparePage(p);
    await p.goto(url);
    await register(p);

    await p.evaluate(() => {
      const profile = blank();
      profile.accounts[0][1] = 2482050;
      profile.focus = "spending";
      profile.limits["2026-12"] = [760000, 0, 0, 0, 0, 0];
      profile.bills = [
        ["Internet", 79900, "2026-12-15"],
        ["Electricity", 65000, "2026-12-18"],
        ["Insurance", 45000, "2026-12-23"],
      ];
      localStorage.personal = JSON.stringify(profile);
      localStorage.space = "personal";
    });
    await p.reload();
    await p.waitForSelector(".balance");
    await p.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
    await p.evaluate(async () => { await load(); render(); });
    const questions = [
      "Can I afford an iPhone 16 for N$12,000?",
      "Can I afford N$6 000?",
      "Can I afford 2 tickets at N$4,000 each?",
      "Which bills are due in the next seven days?",
    ];
    for (const model of [false, true]) {
      const titles = await p.evaluate(
        async ({ questions, model }) => {
          const titles = [];
          for (const q of questions) {
            const kind = model ? await interpret(q) : null;
            if (model && !kind) throw Error("Model unavailable");
            titles.push(moneyReply(q, kind)[1]);
          }
          return titles;
        },
        { questions, model },
      );
      console.log(model ? "model" : "fallback", titles);
      assert.match(titles[0], /6,299 short/);
      assert.match(titles[1], /299 short/);
      assert.match(titles[2], /total purchase price/);
      assert.match(titles[3], /1,449 outstanding/);
    }
    await click("Bills");
    await click("Bill:0");
    await click("ToggleBill:0");
    await p.selectOption("dialog [name=c]", "0");
    const before = await p.evaluate(() => balance(-1));
    await p.click("dialog form .primary");
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), before - 79900);
    await click("Bill:0");
    await click("ToggleBill:0");
    await click("UndoPayment:0");
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), before);
    await p.evaluate(async () => {
      d.tx.unshift({ n: "Internet", a: 0, c: 0, v: -79900, date: now });
      await save();
    });
    await click("Bill:0");
    await click("ToggleBill:0");
    await p.selectOption("dialog [name=link]", { index: 1 });
    await p.click("dialog form .primary");
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), before - 79900);
    await click("Bill:0");
    await click("ToggleBill:0");
    await click("UndoPayment:0");
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), before - 79900);
    await p.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const r = indexedDB.open("headroom");
        r.onsuccess = () => resolve(r.result);
      });
      await new Promise((resolve) => {
        const tx = db.transaction(["profiles", "journal"], "readwrite");
        tx.objectStore("profiles").clear();
        tx.objectStore("journal").clear();
        tx.oncomplete = resolve;
      });
      db.close();
      let x = blank();
      x.name = "Legacy";
      x.focus = "spending";
      x.accounts[0][1] = 120000;
      x.accounts.push(["Cash", 0, "Cash"]);
      x.tx = [
        { n: "To Cash", v: -10000, c: -2, a: 0, date: "2026-01-01" },
        { n: "From Main", v: 10000, c: -2, a: 1, date: "2026-01-01" },
      ];
      localStorage.personal = JSON.stringify(x);
      localStorage.space = "personal";
    });
    await p.reload();
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), 120000);
    const other = await context.newPage();
    await other.goto(url);
    await other.waitForSelector(".balance");
    await click("New");
    await click("Expense");
    await p.fill("[name=n]", "Taxi");
    await p.fill("[name=v]", "175");
    await p.click("form .primary");
    await p.waitForSelector(".balance");
    await click("Profile", other);
    await click("Rename", other);
    await other.fill("[name=n]", "Updated");
    let warning = "";
    other.on("dialog", async (dialog) => {
      warning = dialog.message();
      await dialog.dismiss();
    });
    await other.click("dialog form .primary");
    await other.waitForFunction(() => !saving);
    assert.match(warning, /Another tab/);
    await p.reload();
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), 102500);
    await p.evaluate(() => {
      go("Transaction", 0);
      history.back();
    });
    await p.waitForFunction(() => page === "Home");
    await p.evaluate(async () => {
      d.tx.unshift({ n: "Food", v: -200, c: 2, a: 0, date: now });
      await save();
      history.forward();
    });
    await p.waitForSelector("form[data-form=entry]");
    assert.equal(await p.inputValue("[name=n]"), "Taxi");
    await p.evaluate(() => history.back());
    await p.waitForFunction(() => page === "Home");
    await p.evaluate(async () => {
      d.tx.splice(1, 1);
      await save();
      history.forward();
    });
    await p.waitForFunction(() => page === "Transactions");
    assert.equal(await p.locator("form[data-form=entry]").count(), 0);
    const lines = await p.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const req = indexedDB.open("headroom");
        req.onsuccess = () => resolve(req.result);
      });
      return new Promise((resolve) => {
        const req = db.transaction("journal").objectStore("journal").getAll();
        req.onsuccess = () => resolve(req.result.flatMap((r) => r.changes));
      });
    });
    assert(lines.some((t) => t.reversal));
    assert(lines.every((t) => t.lines.reduce((s, l) => s + l[1], 0) === 0));
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await context.setOffline(true);
    await p.reload();
    await idle();
    assert.equal(await p.evaluate(() => balance(-1)), 119800);
    await context.setOffline(false);
    await click("Profile");
    await click("Rename");
    await p.fill("dialog [name=n]", "Failed");
    await p.evaluate(() => {
      records.write = async () => {
        throw Error("quota");
      };
    });
    p.once("dialog", (dialog) => dialog.dismiss());
    await p.click("dialog form .primary");
    await idle();
    assert.equal(await p.evaluate(() => d.name), "Legacy");
    assert(await p.isVisible("dialog form"));
    const bad = await browser.newPage();
    await preparePage(bad);
    await bad.goto(url);
    await register(bad);
    await bad.evaluate(() => {
      localStorage.personal = "broken";
      localStorage.space = "personal";
    });
    await bad.reload();
    await bad.waitForSelector("[role=alert]");
    assert.equal(await bad.evaluate(() => localStorage.personal), "broken");
    assert.deepEqual(errors, []);
    console.log("Finance checks passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
