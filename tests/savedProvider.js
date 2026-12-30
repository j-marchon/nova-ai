import { vi } from "vitest";

/* A new library starts without a provider (tests/providers.test.js). The rest
   of the tests are about someone who has added OpenRouter. A mock, so nothing
   of Nova is loaded before a test file sets up its own mocks. */
vi.mock("../src/lib/data.js", async (original) => {
  const data = await original();
  const { newProvider } = await import("../src/lib/providers.js");
  Object.assign(data.emptyData.settings, { providers: [newProvider("openrouter")], activeProvider: "openrouter" });
  return data;
});
