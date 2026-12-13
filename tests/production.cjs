// Public, read-only smoke test. Use an isolated profile and no account data.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    });
    const errors = [];
    page.on("pageerror", e => errors.push(e.name));
    page.on("response", r => {
      if (r.status() >= 400 && new URL(r.url()).origin === origin)
        errors.push(String(r.status()));
    });
    const origin = "https://saldo-nad.didireloaded.chatgpt.site";
    await page.goto(origin, {waitUntil:"domcontentloaded"});
    await page.waitForSelector(".intro");
    assert.equal(await page.locator("[data-a=Setup]").count(), 0);
    assert.equal(await page.locator("nav").isVisible(), false);
    assert.equal(await page.locator(".balance").count(), 0);
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
    const token = page.waitForResponse(r => r.url().includes("exchangeRecaptchaEnterpriseToken"));
    await page.locator('[data-a="Headroom account"]').click();
    await page.waitForSelector("dialog input[type=email]");
    await page.waitForSelector('dialog [data-a="Cloud:google"]');
    const response = await token;
    assert.equal(response.status(), 200);
    assert.ok((await response.json()).token);
    await page.context().setOffline(true);
    await page.goto(origin + "/privacy.html");
    await page.waitForSelector("#terms");
    await page.goto(origin);
    await page.waitForSelector(".intro");
    assert.deepEqual(errors, []);
    console.log("Live startup, sign-in controls, App Check, offline terms and relaunch passed");
  } finally { await browser.close(); }
})();
