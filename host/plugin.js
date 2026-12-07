// OpenGMK as a GEMS plugin (the GEMS spec §4): the module a host imports, published as host.js. The
// session is Rust (opengmk_host.js, from host/src); the engine runs in worker.js. Importing this
// touches nothing: both wasm modules load in `create`.

const EXE_RE = /\.(exe|gm81|gmk)$/i;
// GameMaker Studio's game data: a game that ships it runs on a Studio runner, whose .exe is not GM8's.
const STUDIO_DATA_RE = /(^|\/)(data\.win|game\.(unx|ios|droid))$/i;
// Named in a Studio runner's own image (GMS 1.4 VM and YYC alike), never in a GameMaker 8 runner's.
const STUDIO_RUNNER_MARKS = ["options.ini", "audiogroup"];

/** Whether `file` is a Studio runner, by its PE sections: not the GM8 data appended after them,
 *  which may be huge. Any doubt (not a PE, a packed runner) answers false. */
async function isStudioRunner(file) {
  if (!file.read) return false;
  const read = async (start, end) => (await file.readRange?.(start, end)) ?? (await file.read()).subarray(start, end);
  const head = await read(0, 4096);
  if (head.length < 0x40 || head[0] !== 0x4d || head[1] !== 0x5a) return false;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const pe = view.getUint32(0x3c, true);
  if (pe + 24 > head.length) return false;
  const table = pe + 24 + view.getUint16(pe + 20, true);
  let end = 0;
  for (let at = table, i = 0; i < view.getUint16(pe + 6, true) && at + 40 <= head.length; i++, at += 40) {
    end = Math.max(end, view.getUint32(at + 20, true) + view.getUint32(at + 16, true));
  }
  // shortcut: reads at most 64MB of sections; a Studio runner is under 20MB.
  const text = new TextDecoder("latin1").decode(await read(0, Math.min(end, file.size, 64 << 20)));
  return STUDIO_RUNNER_MARKS.every((mark) => text.includes(mark));
}

export default {
  id: "opengmk-input-test",
  apiVersion: 5,
  capabilities: {
    // The audio-cache knobs. The defaults are the conservative ones; a host that knows its device says.
    settings: [
      { kind: "flag", key: "audio.lazy", default: false, limited: true },
      { kind: "number", key: "audio.shortCompressedBytes", default: 256 * 1024, min: 0, unit: "bytes" },
      { kind: "number", key: "audio.shortDurationSecs", default: 5, min: 0, unit: "seconds" },
      { kind: "number", key: "audio.musicBudgetBytes", default: 192 * 1024 * 1024, min: 0, unit: "bytes" },
      { kind: "number", key: "audio.midiSampleRate", default: 22050, min: 8000, unit: "hertz" },
    ],
  },

  /** By extension: a GameMaker 8 runner is an ordinary .exe until it is parsed. A game that
   *  carries Studio data is declined, since its .exe is the Studio runner, and so is a Studio
   *  runner with no data beside it (YYC). */
  async accepts(files) {
    if (files.files.some((file) => STUDIO_DATA_RE.test(file.path))) return null;
    const entry = files.files.find((file) => EXE_RE.test(file.path));
    // A host may list a game before it has its bytes, and reading then fails: that is doubt, not a no.
    if (!entry || (await isStudioRunner(entry).catch(() => false))) return null;
    return { confidence: "probable", entry: entry.path };
  },

  async create(host) {
    let glue;
    try {
      glue = await import("./opengmk_host.js");
      await glue.default();
    } catch (error) {
      const detail = String(error);
      throw Object.assign(new Error(`asset-unavailable: ${detail}`), {
        name: "EngineError",
        engineError: true,
        code: "asset-unavailable",
        detail,
      });
    }
    // Beside this module, not at `assets.base`, which may be a CDN holding only the SoundFont.
    return glue.createSession(host, new URL("worker.js", import.meta.url).href);
  },
};
