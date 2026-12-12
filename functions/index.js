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
