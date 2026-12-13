const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { preparePage, register } = require("./session.cjs");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [320, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: 800 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
      });
      const p = await context.newPage();
      p.setDefaultTimeout(6500);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await preparePage(p);
      await p.goto(process.env.TEST_URL || "http://127.0.0.1:8191");
      const click = (a) =>
        p
          .locator('[data-a="' + a + '"]')
          .first()
          .click();
      await register(p);
      await p.fill("[name=n]", "Voice test");
      await p.fill("[name=v]", "1000");
      await click("Next");
      await p.click("form .primary:not([type=button])");
      await p.waitForSelector(".balance");
      const start = await p.evaluate(() => balance(-1));
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await context.setOffline(true);
      await click("New");
      await click("Voice");
      assert.equal(await p.locator("[data-a=AIVoice]").count(), 0);
      const submit = () => p.click("dialog form .primary");
      await p.fill("dialog [name=n]", "2 tickets at 40 each");
      await submit();
      await p.getByText(/Use digits/).waitFor();
      await p.fill("dialog [name=n]", "Taxi 50, groceries 240 and 80 petrol");
      await submit();
      await p.waitForSelector(".expenseDraft");
      assert.equal(await p.evaluate(() => balance(-1)), start);
      assert.match(await p.innerText("#batchTotal"), /370/);
      assert(
        await p.evaluate(() => dialog.scrollWidth <= dialog.clientWidth + 1),
      );
      if (process.env.SHOTS)
        await p.screenshot({
          path: process.env.SHOTS + "/batch" + width + ".png",
        });
      await p.fill("[name=amount0]", "52.50");
      assert.match(await p.innerText("#batchTotal"), /372.50/);
      await submit();
      await p.waitForFunction(() => !dialog.open && !saving);
      assert.equal(await p.evaluate(() => balance(-1)), start - 37250);
      await p.reload();
      await p.waitForSelector(".balance");
      assert.equal(await p.evaluate(() => balance(-1)), start - 37250);
      await context.setOffline(false);
      // Only a local UI fixture. No network access to Gemini or Firebase Functions.
      await p.evaluate(() => {
        window.canAssist = () => true;
        const uid = headroomCloud.user().uid;
        headroomCloud.user = () => ({ uid });
        window.calls = [];
        headroomCloud.assist = async (flow, input) => {
          calls.push({ flow, input });
          if (flow === "voiceExpenseFlow")
            return { entries: [{ label: "Taxi", amount: "70", category: 4 }] };
          if (flow === "receiptAnalysisFlow")
            return { merchant: 0, total: 2, items: [1], category: 2 };
          return { explanation: "Review the recorded amount.", evidence: [0] };
        };
      });
      await click("New");
      await click("Voice");
      await p.fill("dialog [name=n]", "Taxi 70");
      await click("AIVoice");
      assert.equal(await p.evaluate(() => calls.length), 0);
      await p.click("dialog .secondary");
      assert.equal(await p.inputValue("dialog [name=n]"), "Taxi 70");
      await click("AIVoice");
      await p.click("dialog .primary");
      await p.waitForSelector(".expenseDraft");
      await p.locator("dialog [data-a=Close]").click();
      for (const intent of ["afford", "spending", "income"]) {
        await p.evaluate((intent) => {
          d.history = [
            [
              "Question",
              "N$40",
              { detail: "Today", rows: [["Taxi", "N$40"]], ctx: { intent } },
            ],
          ];
          go("Ask Headroom");
        }, intent);
        await click("AIExplain:0");
        await p.click("dialog .primary");
        await p.getByText("Review the recorded amount.").waitFor();
        await p.locator("dialog [data-a=Close]").click();
      }
      await p.evaluate(() => {
        go("Scan");
        const f = document.querySelector("#review form");
        receiptAssist(f, ["Supermarket", "Milk 40.00", "TOTAL 40.00"]);
        f.querySelector(".secondary").click();
      });
      await p.click("dialog .primary");
      await p.getByText("Apply to draft").click();
      assert.equal(await p.inputValue("#review [name=v]"), "40.00");
      assert.deepEqual(await p.evaluate(() => calls.map((c) => c.flow)), [
        "voiceExpenseFlow",
        "affordabilityFlow",
        "spendingInsightsFlow",
        "financialAssistantFlow",
        "receiptAnalysisFlow",
      ]);
      assert.equal(await p.evaluate(() => balance(-1)), start - 37250);
      assert.deepEqual(errors, []);
      console.log(width, "offline batch, consent, five routes, drafts passed");
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
