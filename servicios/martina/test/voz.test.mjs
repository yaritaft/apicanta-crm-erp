// La nota de voz se acelera con ffmpeg sin romperse: si ffmpeg falla, sale el audio original.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { acelerar } = await import("../src/voz.mjs");

const hayFfmpeg = (() => { try { execFileSync("ffmpeg", ["-version"]); return true; } catch { return false; } })();

test("con factor 1 devuelve el mismo audio", async () => {
  const b = Buffer.from("x".repeat(2000));
  assert.equal(await acelerar(b, 1), b);
});

test("si no es un mp3 válido, devuelve el original", async () => {
  const b = Buffer.from("no es audio".repeat(200));
  assert.equal(await acelerar(b, 1.18), b);
});

test("acelera un mp3 de verdad (más corto)", { skip: !hayFfmpeg }, async () => {
  const mp3 = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-b:a", "128k", "-f", "mp3", "pipe:1"]);
  const rapido = await acelerar(mp3, 1.5);
  assert.notEqual(rapido, mp3);
  assert.ok(rapido.length < mp3.length * 0.85);
});
