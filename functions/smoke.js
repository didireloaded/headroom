import { createHelloFlow } from "./flow.js";

if (!process.env.GOOGLE_GENAI_API_KEY) {
  console.error(
    "Set GOOGLE_GENAI_API_KEY in the server environment before running this check.",
  );
  process.exitCode = 1;
} else {
  try {
    const helloFlow = createHelloFlow(process.env.GOOGLE_GENAI_API_KEY);
    console.log(await helloFlow(process.argv[2] ?? "Chris"));
  } catch {
    console.error(
      "Greeting failed. Check the name, server credentials, model availability and quota.",
    );
    process.exitCode = 1;
  }
}
