const esbuild = require("esbuild");
let bundle;
async function preparePage(page) {
  bundle ||= esbuild.build({
    entryPoints: ["src/cloud.js"],
    bundle: true,
    define: { EMULATORS: "true" },
    write: false,
  });
  const result = await bundle;
  await page.route("**/cloud.js", route => route.fulfill({
    contentType: "application/javascript",
    body: result.outputFiles[0].text,
  }));
}
async function register(page) {
  await page.locator("[data-a=NewAccount]").click();
  await page.fill("dialog [name=email]", "gate-" + crypto.randomUUID() + "@example.test");
  await page.fill("dialog [name=password]", "emulator-test-only!");
  await page.locator("dialog form button.primary").click();
  await page.waitForSelector('[data-page="Setup"]');
}
module.exports = { preparePage, register };
