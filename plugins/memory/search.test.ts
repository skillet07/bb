import { describe, expect, it } from "vitest";
import {
  createFakePluginHost,
  startPlugin,
  type FakePluginHost,
} from "@get-bb/plugin/bb-only/testing";
import memoryPlugin from "./server";
import { stemRussian } from "./russian-stemmer";

async function loadPlugin(): Promise<FakePluginHost> {
  const host = createFakePluginHost({ pluginId: "memory" });
  await startPlugin(memoryPlugin, { bb: host.bb });
  return host;
}

async function addGlobal(
  host: FakePluginHost,
  name: string,
  summary: string,
  details = `${summary} Подробности.`,
): Promise<string> {
  const result = await host.harness.runCli(
    [
      "add",
      "--scope",
      "global",
      "--name",
      name,
      "--summary",
      summary,
      "--details",
      details,
      "--reason",
      "Durable fact used by a future thread",
      "--json",
    ],
    { projectId: "project-a", threadId: "thread-a" },
  );
  expect(result.exitCode, result.stderr).toBe(0);
  return JSON.parse(result.stdout ?? "").memory.id as string;
}

async function searchIds(host: FakePluginHost, query: string) {
  const result = await host.harness.runCli(
    ["search", query, "--scope", "all", "--json"],
    { projectId: "project-a" },
  );
  expect(result.exitCode, result.stderr).toBe(0);
  return (JSON.parse(result.stdout ?? "").memories as Array<{ id: string }>).map(
    (memory) => memory.id,
  );
}

describe("russian stemmer", () => {
  it.each([
    [["сценарий", "сценарии", "сценариев", "сценариям", "сценарием"], "сценар"],
    [["клиент", "клиенты", "клиентов", "клиентами", "клиенту"], "клиент"],
    [["публикация", "публикации", "публикацию", "публикаций"], "публикац"],
  ])("reduces word forms of %j to one stem", (forms, expected) => {
    expect([...new Set(forms.map(stemRussian))]).toEqual([expected]);
  });

  it("leaves short words and non-Cyrillic words alone", () => {
    expect(stemRussian("бот")).toBe("бот");
    expect(stemRussian("telegram")).toBe("telegram");
  });

  it("treats ё as е", () => {
    expect(stemRussian("ёлки")).toBe(stemRussian("елки"));
  });
});

describe("search across Russian word forms", () => {
  it("finds a memory written in another grammatical form", async () => {
    const host = await loadPlugin();
    const id = await addGlobal(
      host,
      "scripts-from-winners",
      "Сценарии роликов писать адаптацией победителей конкурентов",
    );
    await addGlobal(host, "unrelated", "Оплата нейросетей из России картой");

    expect(await searchIds(host, "сценарий")).toEqual([id]);
    expect(await searchIds(host, "сценариев ролика")).toEqual([id]);
    expect(await searchIds(host, "конкурент")).toEqual([id]);
  });

  it("matches a query spelled with ё against text spelled with е", async () => {
    const host = await loadPlugin();
    const id = await addGlobal(host, "yo-spelling", "Счет клиента закрыт");
    expect(await searchIds(host, "счёта")).toEqual([id]);
  });

  it("still ranks the exact form and keeps English search working", async () => {
    const host = await loadPlugin();
    const id = await addGlobal(
      host,
      "sqlite-tests",
      "Use migrated in-memory SQLite for database tests.",
    );
    expect(await searchIds(host, "SQLite")).toEqual([id]);
    expect(await searchIds(host, "test")).toEqual([id]);
  });

  it("does not turn short stems into broad prefix matches", async () => {
    const host = await loadPlugin();
    await addGlobal(host, "pri-words", "Прибыль и прием клиентов");
    expect(await searchIds(host, "при")).toEqual([]);
  });
});
