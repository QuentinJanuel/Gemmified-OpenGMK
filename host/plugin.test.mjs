import assert from "node:assert/strict";
import test from "node:test";
import plugin from "./plugin.js";

const index = (...paths) => ({ files: paths.map((path) => ({ path, size: 1 })) });

test("takes a GameMaker 8 game by its .exe", async () => {
  // I Wanna See The Moon, and Verve's GM8.2 engine: an .exe and loose data, no Studio data.
  const moon = index("I Wanna See The Moon ver1.2.exe", "Read Me.txt");
  const verve = index("Verve GM82 Engine.exe", "data/music/megaman.ogg", "data/sounds/boss_hit.wav");
  assert.deepEqual(await plugin.accepts(moon), {
    confidence: "probable",
    entry: "I Wanna See The Moon ver1.2.exe",
  });
  assert.equal((await plugin.accepts(verve))?.entry, "Verve GM82 Engine.exe");
});

test("declines a GameMaker Studio game, whose .exe is the Studio runner", async () => {
  // I wanna follow it (GMS1): the runner .exe beside its data.win.
  const followIt = index("options.ini", "D3DX9_43.dll", "data.win", "I wanna follow it.exe");
  assert.equal(await plugin.accepts(followIt), null);
  assert.equal(await plugin.accepts(index("game/Game.exe", "game/DATA.WIN")), null);
  assert.equal(await plugin.accepts(index("runner", "assets/game.unx")), null);
});

test("declines a game with no executable", async () => {
  assert.equal(await plugin.accepts(index("readme.txt")), null);
});

test("declines a Studio runner with no data beside it (YYC), by its own sections", async () => {
  // A PE with one section at 0x200; Studio's marks after the sections (GM8 game data) don't count.
  const pe = (inside, after = "") => {
    const bytes = new Uint8Array(0x400 + after.length);
    const view = new DataView(bytes.buffer);
    bytes.set([0x4d, 0x5a]);
    view.setUint32(0x3c, 0x40, true);
    view.setUint16(0x46, 1, true); // one section
    view.setUint32(0x40 + 24 + 16, 0x200, true); // its raw size
    view.setUint32(0x40 + 24 + 20, 0x200, true); // its raw pointer
    bytes.set(new TextEncoder().encode(inside), 0x200);
    bytes.set(new TextEncoder().encode(after), 0x400);
    return bytes;
  };
  const game = (bytes) => ({ files: [{ path: "Game.exe", size: bytes.length, read: async () => bytes }] });
  assert.equal(await plugin.accepts(game(pe("options.ini\0audiogroup"))), null);
  assert.equal((await plugin.accepts(game(pe("options.ini"))))?.entry, "Game.exe");
  assert.equal((await plugin.accepts(game(pe("", "options.ini audiogroup"))))?.entry, "Game.exe");
});

test("takes an .exe it cannot read yet: a host listing a game before downloading it", async () => {
  const unread = () => Promise.reject(new Error("file bytes are not available before download"));
  const listed = { files: [{ path: "Game.exe", size: 1, read: unread, readRange: unread }] };
  assert.equal((await plugin.accepts(listed))?.entry, "Game.exe");
});
