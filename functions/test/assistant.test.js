import test from "node:test";
import assert from "node:assert/strict";
import { createFlows, parseRequest } from "../assistant.js";
import { headroomAI } from "../index.js";
const facts = {
  question: "Can I afford this?",
  result: "N$300 short",
  scope: "After bills",
  rows: [["Rent", "N$600"]],
};
const receipt = {
  lines: ["Store", "Food 5.00", "Total 5.00", "Balance due 2.00"],
};
const voice = { transcript: "Taxi 50, fuel 200" };
test("reject unknown flows, extra fields and unauthorized requests", async () => {
  assert.equal(parseRequest({ flow: "constructor" }), null);
  assert.equal(
    parseRequest({
      flow: "affordabilityFlow",
      input: { ...facts, profile: {} },
    }),
    null,
  );
  for (const [auth, code] of [
    [null, "unauthenticated"],
    [{ token: {} }, "permission-denied"],
    [{ token: { email_verified: true } }, "invalid-argument"],
  ]) {
    await assert.rejects(headroomAI.run({ auth, data: { flow: "other" } }), {
      code,
    });
  }
});
test("all flows validate Gemini JSON and reject unsupported evidence", async (t) => {
  let output;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      candidates: [
        {
          content: { role: "model", parts: [{ text: JSON.stringify(output) }] },
          finishReason: "STOP",
          index: 0,
        },
      ],
    }),
  );
  const flows = createFlows("local-test-placeholder");
  output = { explanation: "Rent reduces what is available.", evidence: [0] };
  for (const key of [
    "financialAssistantFlow",
    "spendingInsightsFlow",
    "affordabilityFlow",
  ])
    assert.deepEqual(await flows[key](facts), output);
  output = { merchant: 0, total: 2, items: [1], category: 2 };
  assert.deepEqual(await flows.receiptAnalysisFlow(receipt), output);
  output.total = 3;
  await assert.rejects(flows.receiptAnalysisFlow(receipt));
  output = {
    entries: [
      { label: "Taxi", amount: "50", category: 4 },
      { label: "fuel", amount: "200", category: 4 },
    ],
  };
  assert.deepEqual(await flows.voiceExpenseFlow(voice), output);
  output.entries[0].amount = "300";
  await assert.rejects(flows.voiceExpenseFlow(voice));
  output = { explanation: "You have N$900", evidence: [0] };
  await assert.rejects(flows.affordabilityFlow(facts));
  output = { explanation: "Check rent.", evidence: [5] };
  await assert.rejects(flows.spendingInsightsFlow(facts));
});
