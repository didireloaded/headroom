const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { preparePage, register } = require("./session.cjs");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const width of [320, 390]) {
      const ctx = await browser.newContext({
        viewport: { width, height: width === 320 ? 568 : 844 },
        hasTouch: true, isMobile: true, permissions: ["notifications"],
      });
      const p = await ctx.newPage();
      const errors = [];
      p.on("pageerror", e => errors.push(e.message));
      p.setDefaultTimeout(5000);
      const click = a => p.locator('[data-a="' + a + '"]').first().click();
      const shot = async name => {
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (process.env.CAPTURE) await p.screenshot({path: "/tmp/hr-" + name + width + ".png", fullPage: true, animations: "disabled"});
      };
      await preparePage(p);
      await p.goto(process.env.TEST_URL || "http://127.0.0.1:8191");
      await p.waitForSelector(".intro");
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await shot("welcome");
      await register(p);
      await shot("setup");
      await click("Next");
      assert(await p.locator("[name=n]").isVisible());
      await p.fill("[name=n]", "Sam");
      await click("Next");
      await click("Previous");
      await click("Next");
      await p.click("form .primary:not([type=button])");
      await click("Profile");
      await click("Settings");
      await shot("settings");
      assert.doesNotMatch(await p.innerText("main"), /demo|JSON|prototype|undefined/i);
      await click("Theme");
      await click("Hide");
      await click("Notifications");
      await click("PhoneAlert");
      await p.waitForSelector('dialog :text("Turn off phone alerts")');
      await click("PhoneAlert");
      await click("Close");
      await click("StorageInfo");
      await click("Close");
      await click("ExportInfo");
      await click("Close");
      await click("CheckUpdate");
      await p.waitForSelector('dialog :text("up to date")');
      await click("Close");
      await ctx.setOffline(true);
      await p.reload();
      await p.waitForSelector(".balance");
      assert.match(await p.innerText(".balance"), /•••/);
      assert.equal(await p.locator("html.dark").count(), 0);
      await p.evaluate(() => headroomCloud.logout());
      await p.waitForSelector(".intro");
      assert.equal(await p.locator(".balance").count(), 0);
      assert.equal(await p.locator("nav").isVisible(), false);
      assert.equal(await p.locator("[data-a=Setup]").count(), 0);
      assert.deepEqual(errors, []);
      await ctx.close();
      console.log("Mobile settings and offline reload passed", width);
    }
  } finally { await browser.close(); }
})();
