import { monoflopCarry } from "@tripot/shared/carry/monoflop";
import { pack, readCopy, unpack, type Table } from "@tripot/shared/carry";
import { afterEach, expect, it, vi } from "vitest";
import type { FromWorker, ToWorker } from "./talk.js";

afterEach(() => (vi.useRealTimers(), vi.restoreAllMocks(), vi.unstubAllGlobals(), vi.resetModules()));

it("un chargement lent ne retarde pas l'horloge du porteur", async () => {
  const said: FromWorker[] = [];
  const me = { postMessage: (m: FromWorker) => void said.push(m), setTimeout: () => 0, onmessage: (_: { data: ToWorker }) => {} };
  vi.stubGlobal("self", me);
  await import("./carrier.worker.js");
  const seats = ["ana", "bob"].map((id, color) => ({ id, name: id, color }));
  const settings = monoflopCarry.def.settings.parse({});
  const game = monoflopCarry.def.engine!.create(seats, settings as never, { rng: () => 0, now: 0 });
  const state: Table = { game, seq: 1, done: {}, since: {}, asleep: [], pausedAt: 0 };
  const bytes = await pack({ term: 0, at: 0, state });
  // La page est en avance d'une heure sur le serveur ; le jeu met huit secondes à se charger.
  vi.useFakeTimers({ toFake: ["Date", "performance"], now: 10_000_000 });
  const run: ToWorker = { t: "run", term: 1, game: "monoflop", seats, settings, copies: [{ term: 0, bytes }], paused: true, gone: [], next: "", here: ["ana", "bob"], clock: -3_600_000, known: {} };
  me.onmessage({ data: run });
  me.onmessage({ data: { t: "here", ids: ["ana"], clock: -3_600_000 } });
  vi.setSystemTime(10_008_000);
  vi.spyOn(performance, "now").mockReturnValue(performance.now() + 8000);
  await vi.waitFor(() => expect(said.some((m) => m.t === "ready" || m.t === "unable")).toBe(true), { timeout: 10_000 });
  expect(said.map((m) => m.t)).toContain("ready");
  me.onmessage({ data: { t: "stop" } });
  await vi.waitFor(() => expect(said.some((m) => m.t === "copy")).toBe(true), { timeout: 10_000 });
  const copy = said.filter((m) => m.t === "copy").at(-1) as Extract<FromWorker, { t: "copy" }>;
  expect((readCopy((await unpack(copy.bytes, 1e6))!.value)!.state as Table).pausedAt).toBe(6_408_000);
}, 20_000);
