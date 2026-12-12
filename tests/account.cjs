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
      p.on("pageerror", (e) => console.error(e.message));
      await p.route("**/cloud.js", (r) =>
        r.fulfill({
          contentType: "application/javascript",
          body: code.outputFiles[0].text,
        }),
      );
      await p.goto("http://127.0.0.1:8191");
      await p.waitForSelector("[data-a=Explore]");
      assert(await p.evaluate(() => headroomCloud.user() === null));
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
    await p.getByText("Check your inbox", { exact: false }).waitFor();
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
    await click("Cloud:setup");
    await p.fill("[name=n]", "Test profile");
    await p.fill("[name=v]", "1240");
    await click("Next");
    await p.click("form .primary:not([type=button])");
    await click("Profile");
    await click("Headroom account");
    await click("Cloud:backup");
    await p.fill("[name=pass]", pass);
    await p.fill("[name=again]", pass);
    await submit();
    await p.getByText("Encrypted backup saved.").waitFor();
    await click("Cloud:logout");
    await p.waitForSelector("dialog [name=email]");
    p = await open();
    await click("Headroom account");
    await credentials();
    await click("Cloud:restore");
    await p.fill("[name=pass]", pass + "x");
    await submit();
    await p.getByText(/Check your backup passphrase/).waitFor();
    await p.fill("[name=pass]", pass);
    await submit();
    await p.waitForSelector(".balance");
    assert.deepEqual(await p.evaluate(() => [mode, d.name, balance(-1)]), [
      "personal",
      "Test profile",
      124000,
    ]);
    console.log(
      "Email signup, verification, logout, login, encrypted backup, wrong passphrase and clean-device restore passed",
    );
    p = await open();
    await click("Headroom account");
    const popup = p.waitForEvent("popup");
    await click("Cloud:google");
    const oauth = await popup;
    assert.equal(new URL(oauth.url()).hostname, "127.0.0.1");
    await oauth.getByText("Add new account", { exact: false }).click();
    await oauth.getByText("Auto-generate user information").click();
    await oauth.locator("button[type=submit]").last().click();
    await p.waitForSelector('[data-a="Cloud:logout"]');
    console.log("Google popup sign-in passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
