const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  esbuild = require("esbuild");
(async () => {
  const code = await esbuild.build({
    entryPoints: ["src/cloud.js"],
    bundle: true,
    define: { EMULATORS: "true" },
    write: false,
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const email = "mobile" + Date.now() + "@example.test",
      pw = "local-test-only!",
      pass = "synthetic secure passphrase";
    async function open() {
      const p = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        serviceWorkers: "block",
      });
      p.setDefaultTimeout(15000);
      p.on("pageerror", (e) => console.error(e.stack));
      await p.route("**/cloud.js", (r) =>
        r.fulfill({
          contentType: "application/javascript",
          body: code.outputFiles[0].text,
        }),
      );
      await p.goto(process.env.TEST_URL || "http://127.0.0.1:8191");
      await p.waitForSelector("[data-a=NewAccount]");
      assert(await p.evaluate(() => headroomCloud.user() === null));
      assert.equal(await p.locator("[data-a=Setup]").count(), 0);
      await p.evaluate(() => go("Home"));
      assert.equal(await p.locator(".balance").count(), 0);
      assert.equal(await p.locator("nav").isVisible(), false);
      return p;
    }
    let p = await open();
    const click = (a) =>
      p
        .locator('[data-a="' + a + '"]')
        .first()
        .click();
    const submit = () => p.click("dialog form .primary");
    const credentials = async () => {
      await p.fill("dialog [name=email]", email);
      await p.fill("dialog [name=password]", pw);
      await submit();
    };
    await click("Headroom account");
    await click("Cloud:register");
    await credentials();
    await p.waitForSelector('[data-page="Setup"]');
    await p.evaluate(() => go("Home"));
    assert.equal(await p.locator(".balance").count(), 0);
    await p.reload();
    await p.waitForSelector('[data-page="Setup"]');
    assert.equal(await p.locator("nav").isVisible(), false);
    await p.selectOption("[name=focus]", "saving");
    await p.fill("main [name=n]", "Test profile");
    await p.fill("main [name=v]", "1240");
    await click("Next");
    await p.fill("[name=goal]", "Emergency fund");
    await p.fill("[name=target]", "5000");
    await p.click("form[data-form=welcome] button.primary:not([type=button])");
    await p.waitForSelector(".balance");
    assert.equal(await p.locator("dialog[open]").count(), 0);
    await click("Headroom account");
    const origin = "http://127.0.0.1:9099";
    const codes = await (
      await fetch(origin + "/emulator/v1/projects/demo-headroom/oobCodes")
    ).json();
    const oobCode = codes.oobCodes.find((c) => c.email === email).oobCode;
    assert(
      (
        await fetch(
          origin +
            "/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-key",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ oobCode }),
          },
        )
      ).ok,
    );
    await click("Cloud:refresh");
    await click("Cloud:move");
    const unlock = async (create = false) => {
      await p.fill("dialog [name=pass]", pass);
      if (create) await p.fill("dialog [name=again]", pass);
      await submit();
      await p.waitForSelector(".balance");
      await p.waitForFunction(() => sync.message === "Synced");
    };
    await unlock(true);
    if (process.env.SHOTS) await p.waitForTimeout(700);
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + "/dashboard.png" });
    assert.equal(await p.evaluate(() => d.focus), "saving");
    assert.deepEqual(await p.evaluate(() => d.goals[0]), ["Emergency fund", 0, 500000]);
    console.log("Personalised onboarding and first account passed");
    const first = p;
    p = await open();
    await click("Headroom account");
    await credentials();
    await click("Cloud:unlock");
    await p.fill("[name=pass]", pass + "x");
    await submit();
    await p.getByText(/Check your security password/).waitFor();
    await unlock();
    assert.equal(await p.evaluate(() => balance(-1)), 124000);
    const spend = async (name) => {
      await click("New");
      await click("Expense");
      await p.fill("[name=n]", name);
      await p.fill("[name=v]", "50");
      await p.click("form .primary");
      await p.waitForSelector(".balance");
    };
    await p.context().setOffline(true);
    await spend("offline taxi");
    assert.equal(await p.evaluate(() => balance(-1)), 119000);
    await p.context().setOffline(false);
    await first.waitForFunction(() => balance(-1) === 119000);
    console.log("Offline queue, reconnect and second device passed");
    await p.waitForFunction(() => sync.message === "Synced");
    const second = p;
    await second.context().setOffline(true);
    await spend("device two");
    p = first;
    await spend("device one");
    await p.waitForFunction(() => sync.message === "Synced");
    await second.context().setOffline(false);
    await second.waitForFunction(() => sync.conflict);
    assert.equal(await first.evaluate(() => d.tx[0].n), "device one");
    assert.equal(await second.evaluate(() => d.tx[0].n), "device two");
    p = second;
    await click("Headroom account");
    await click("Cloud:resolve");
    await click("Cloud:accept");
    await p.waitForFunction(() => d.tx[0].n === "device one" && !sync.conflict);
    console.log("Offline conflict protected both versions");
    p = first;
    await click("Profile");
    await click("Headroom account");
    if (process.env.SHOTS) await p.waitForTimeout(700);
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + "/account.png" });
    await click("Cloud:backup");
    await p.fill("[name=pass]", pass);
    await p.fill("[name=again]", pass);
    await submit();
    await p.getByText("Encrypted backup saved.").waitFor();
    const userId = await p.evaluate(() => headroomCloud.user().uid);
    await click("Cloud:logout");
    await p.waitForSelector("dialog [name=email]");
    assert(!(await p.innerText("body")).includes("Test profile"));
    await second.close();
    const emulator =
      "http://127.0.0.1:8082/v1/projects/demo-headroom/databases/(default)/documents/users/" +
      userId +
      "/sync/current";
    // Simulate the previous release with only a manual backup in the emulator.
    assert(
      (
        await fetch(emulator, {
          method: "DELETE",
          headers: { Authorization: "Bearer owner" },
        })
      ).ok,
    );
    p = await open();
    await click("Headroom account");
    await credentials();
    await p.locator(".accountOptions summary").click();
    await click("Cloud:restore");
    await p.fill("[name=pass]", pass + "x");
    await submit();
    await p.getByText(/Check your security password/).waitFor();
    await p.fill("[name=pass]", pass);
    await submit();
    await p.waitForSelector(".balance");
    assert.deepEqual(await p.evaluate(() => [mode, d.name, balance(-1)]), [
      "personal",
      "Test profile",
      114000,
    ]);
    console.log(
      "Email signup, verification, logout, login, encrypted backup, wrong passphrase and clean-device restore passed",
    );
    await p.waitForFunction(() => sync.message === "Synced");
    await click("Profile");
    await click("Settings");
    await click("DeleteAccount");
    assert.equal(await p.locator("dialog h2").innerText(), "Delete account");
    await p.fill("dialog [name=confirm]", "DELETE");
    await p.fill("dialog [name=password]", pw);
    await submit();
    await p.waitForSelector("dialog [name=email]");
    assert.equal(
      (await fetch(emulator, { headers: { Authorization: "Bearer owner" } }))
        .status,
      404,
    );
    console.log("Reauthenticated account deletion passed");
    p = first;
    const popup = p.waitForEvent("popup");
    await click("Cloud:google");
    const oauth = await popup;
    assert.equal(new URL(oauth.url()).hostname, "127.0.0.1");
    await oauth.getByText("Add new account", { exact: false }).click();
    await oauth.getByText("Auto-generate user information").click();
    await oauth.locator("button[type=submit]").last().click();
    await p.waitForFunction(() => ["Setup", "Account access"].includes(main.dataset.page)).catch(async error => {
      console.error("Google entry state", (await p.innerText("body")).slice(0, 600));
      throw error;
    });
    assert(!(await p.innerText("body")).includes("Test profile"));
    console.log("Google popup and account isolation passed");
    await p.evaluate(() => {
      const x = blank();
      x.name = "Existing tracker";
      x.focus = "spending";
      x.accounts[0][1] = 18500;
      localStorage.personal = JSON.stringify(x);
      localStorage.space = "personal";
    });
    await p.reload();
    await p.waitForSelector(".balance");
    await click("Profile");
    await click("Headroom account");
    await click("Cloud:move");
    await unlock(true);
    assert.equal(await p.evaluate(() => balance(-1)), 18500);
    assert(
      await p.evaluate(
        async () =>
          !localStorage.personal &&
          !(await records.read("personal")) &&
          !(await records.read("vault:" + headroomCloud.user().uid)).data,
      ),
    );
    await p.context().setOffline(true);
    await spend("Offline lock");
    assert.equal(await p.evaluate(() => balance(-1)), 13500);
    await click("Headroom account");
    await click("Cloud:lock");
    await p.context().setOffline(false);
    // This suite blocks service workers to inject the emulator bundle.
    await p.reload();
    await p.waitForSelector('[data-a="Cloud:unlock"]');
    await click("Cloud:unlock");
    await unlock();
    assert.equal(await p.evaluate(() => balance(-1)), 13500);
    console.log("Migration, encryption, lock and persistent outbox passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
