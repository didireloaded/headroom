import { test } from "node:test";
import assert from "node:assert/strict";
import { createHelloFlow, model } from "../flow.js";
import { helloFlow } from "../index.js";

test("requires a server secret", () =>
  assert.throws(() => createHelloFlow(""), /GOOGLE_GENAI_API_KEY/));
test("callable rejects anonymous, unverified and malformed requests before generation", async () => {
  const auth = { uid: "fixture", token: { email_verified: true } };
  for (const [req, code] of [
    [{}, "unauthenticated"],
    [{ auth: { uid: "fixture", token: {} } }, "permission-denied"],
    [{ auth, data: { name: "" } }, "invalid-argument"],
    [{ auth, data: { name: "a".repeat(61) } }, "invalid-argument"],
  ])
    await assert.rejects(helloFlow.run(req), { code });
});
test("Genkit sends the greeting to the configured Google model", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const r = new Request(input, init);
    requests.push({ url: r.url, body: await r.json() });
    return Response.json({
      candidates: [
        {
          content: { role: "model", parts: [{ text: "Hello Chris!" }] },
          finishReason: "STOP",
          index: 0,
        },
      ],
    });
  });
  const flow = createHelloFlow("local-test-placeholder");
  assert.equal(await flow("Chris"), "Hello Chris!");
  assert.equal(requests.length, 1);
  assert.equal(
    new URL(requests[0].url).hostname,
    "generativelanguage.googleapis.com",
  );
  assert.ok(requests[0].url.includes(model));
  assert.equal(
    requests[0].body.contents[0].parts[0].text,
    "Hello Gemini, my name is Chris",
  );
});
