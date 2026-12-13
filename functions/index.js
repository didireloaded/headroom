import { parseRequest, createFlows } from "./assistant.js";
import { defineSecret } from "firebase-functions/params";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { createHelloFlow, nameSchema } from "./flow.js";

const apiKey = defineSecret("GOOGLE_GENAI_API_KEY");
let generateGreeting;

export const helloFlow = onCall(
  {
    region: "europe-west3",
    secrets: [apiKey],
    enforceAppCheck: true,
    timeoutSeconds: 30,
    maxInstances: 1,
    concurrency: 2,
  },
  async ({ auth, data }) => {
    if (!auth) throw new HttpsError("unauthenticated", "Sign in first.");
    if (!auth.token.email_verified)
      throw new HttpsError("permission-denied", "Verify your email first.");
    const name = nameSchema.safeParse(data?.name);
    if (!name.success)
      throw new HttpsError(
        "invalid-argument",
        "Enter a name of up to 60 characters.",
      );
    try {
      generateGreeting ??= createHelloFlow(apiKey.value());
      return { text: await generateGreeting(name.data) };
    } catch {
      throw new HttpsError(
        "unavailable",
        "Greeting unavailable. Try again later.",
      );
    }
  },
);

let flows;
// Best-effort burst cap for this instance. No financial payloads are retained.
const requests = new Map();
export const headroomAI = onCall(
  {
    region: "europe-west3",
    secrets: [apiKey],
    enforceAppCheck: true,
    timeoutSeconds: 35,
    maxInstances: 1,
    concurrency: 4,
  },
  async ({ auth, data }) => {
    if (!auth) throw new HttpsError("unauthenticated", "Sign in first.");
    if (!auth.token.email_verified)
      throw new HttpsError("permission-denied", "Verify your email first.");
    const request = parseRequest(data);
    if (!request)
      throw new HttpsError("invalid-argument", "Check the request.");
    const now = Date.now();
    for (const [uid, entry] of requests)
      if (entry.until <= now) requests.delete(uid);
    const entry = requests.get(auth.uid) || { count: 0, until: now + 60000 };
    if (++entry.count > 8)
      throw new HttpsError("resource-exhausted", "Try again in a minute.");
    requests.set(auth.uid, entry);
    try {
      flows ??= createFlows(apiKey.value());
      return await flows[request.key](request.input);
    } catch {
      throw new HttpsError("unavailable", "Could not verify a response.");
    }
  },
);
export {
  configureReminders,
  sendBillReminders,
  clearBillReminders,
} from "./reminders.js";
