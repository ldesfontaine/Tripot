import { LIT } from "@tripot/shared/theheist";
import { expect, it } from "vitest";
import { CLEAR, STUCK, sheer } from "./stuck.js";

it("tout contre la caméra et bien éclairé, il devient translucide, sans hésiter entre les deux", () => {
  expect(sheer(STUCK - 0.01, false, 1, 1)).toBe(true);
  expect(sheer(STUCK + 0.01, false, 1, 1)).toBe(false);
  expect(sheer(STUCK + 0.01, true, 1, 1)).toBe(true);
  expect(sheer(CLEAR + 0.01, true, 1, 1)).toBe(false);
});
it("dans l'ombre, rien ne le trahit : pas de silhouette, même collé à la caméra", () => {
  for (const was of [false, true]) for (const lit of [0, 0.1, LIT - 0.001]) expect(sheer(0.1, was, lit, 1)).toBe(false);
  expect(sheer(0.1, false, LIT, 1)).toBe(true);
});
it("à moitié apparu, ou qui disparaît, il garde son fondu", () => {
  for (const vis of [0, 0.3, 0.9]) expect(sheer(0.1, true, 1, vis)).toBe(false);
});
