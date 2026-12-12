import { googleAI } from "@genkit-ai/googleai";
import { genkit, z } from "genkit";

export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[\p{L}\p{M} .’'-]+$/u);
export const model = "gemini-3.1-flash-lite";

export function createAI(apiKey) {
  if (!apiKey?.trim()) throw new Error("GOOGLE_GENAI_API_KEY is required");
  return genkit({
    plugins: [googleAI({ apiKey })],
    model: googleAI.model(model),
  });
}
export function createHelloFlow(apiKey) {
  const ai = createAI(apiKey);
  return ai.defineFlow(
    {
      name: "helloFlow",
      inputSchema: nameSchema,
      outputSchema: z.string().min(1),
    },
    async (name) => {
      const { text } = await ai.generate({
        system:
          "Reply with a friendly one-sentence greeting. Do not ask for personal information.",
        prompt: `Hello Gemini, my name is ${name}`,
        config: { maxOutputTokens: 256 },
      });
      return text.trim();
    },
  );
}
