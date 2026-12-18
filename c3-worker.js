"use strict";
/* c3-worker.js - runs c3_interp.wasm (the ESP32-C3 interpreter, WASI reactor
   built with -DC3_WEB) in slices of virtual time, so console input and GPIO
   input from the page arrive while the app runs.

   page -> worker  {type:"start", files:{name: ArrayBuffer}, args:[...], speed}
                   {type:"input", bytes: Uint8Array}   console (UART0 RX)
                   {type:"pin", pin, value}            input pin level from the page
                   {type:"adc", pin, mv}               analog input voltage (slider)
                   {type:"speed", value}               virtual ms per wall ms
                   {type:"stop"}                       (tests; the page terminates the worker)
   worker -> page  {type:"output", text}  {type:"gpio", pin, out, value}
                   {type:"pwm", pin, freq, duty}  (duty in 1/10000)
                   {type:"time", ms}      {type:"done", code, message}            */

const EBADF = 8, EINVAL = 28, ENOENT = 44, ENOSYS = 52;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const outDecoder = new TextDecoder();

let inst = null, memory = null, exports = null;
let outBuf = "";
let running = false, speed = 1, lastWall = 0, timer = null;
const pinLevels = new Map();          /* pin -> 0/1 from the page */
const adcLevels = new Map();          /* pin -> millivolts from the page's sliders */
const pendingInput = [];

class ProcExit extends Error {
  constructor(code) { super("exit " + code); this.code = code; }
}

function flush() {
  if (outBuf) { postMessage({ type: "output", text: outBuf }); outBuf = ""; }
}
function view() { return new DataView(memory.buffer); }
function bytes(ptr, len) { return new Uint8Array(memory.buffer, ptr, len); }

function makeWasi(files) {
  const fds = new Map();
  let nextFd = 4;
  const env = [];                     /* no environment: --rom is given */
  function cleanPath(ptr, len) {
    return decoder.decode(bytes(ptr, len)).replace(/^\.\//, "").replace(/^\/+/, "");
  }
  function iov(iovs, i) {
    const v = view();
    return [v.getUint32(iovs + i * 8, true), v.getUint32(iovs + i * 8 + 4, true)];
  }
  return {
    environ_sizes_get(cntPtr, sizePtr) {
      view().setUint32(cntPtr, env.length, true);
      view().setUint32(sizePtr, 0, true);
      return 0;
    },
    environ_get() { return 0; },
    clock_time_get(id, _prec, timePtr) {
      const ms = id === 0 ? Date.now() : performance.now();
      view().setBigUint64(timePtr, BigInt(Math.round(ms * 1e6)), true);
      return 0;
    },
    fd_prestat_get(fd, bufPtr) {
      if (fd !== 3) return EBADF;
      view().setUint8(bufPtr, 0);
      view().setUint32(bufPtr + 4, 1, true);
      return 0;
    },
    fd_prestat_dir_name(fd, pathPtr, pathLen) {
      if (fd !== 3 || pathLen < 1) return EBADF;
      bytes(pathPtr, 1)[0] = 46;      /* "." */
      return 0;
    },
    path_open(dirfd, _df, pathPtr, pathLen, oflags, _rb, _ri, fdflags, fdPtr) {
      if (dirfd !== 3) return EBADF;
      const name = cleanPath(pathPtr, pathLen);
      let entry = files.get(name);
      if (!entry) {
        if (!(oflags & 1)) return ENOENT;                 /* O_CREAT */
        entry = { data: new Uint8Array(256), size: 0 };
        files.set(name, entry);
      } else if (oflags & 8) entry.size = 0;              /* O_TRUNC */
      const fd = nextFd++;
      fds.set(fd, { entry, pos: 0, append: (fdflags & 1) !== 0 });
      view().setUint32(fdPtr, fd, true);
      return 0;
    },
    fd_fdstat_get(fd, statPtr) {
      bytes(statPtr, 24).fill(0);
      const v = view();
      if (fd <= 2) v.setUint8(statPtr, 2);
      else if (fd === 3) v.setUint8(statPtr, 3);
      else if (fds.has(fd)) v.setUint8(statPtr, 4);
      else return EBADF;
      v.setBigUint64(statPtr + 8, 0xffffffffffffffffn, true);
      v.setBigUint64(statPtr + 16, 0xffffffffffffffffn, true);
      return 0;
    },
    fd_fdstat_set_flags() { return 0; },
    fd_read(fd, iovs, count, nPtr) {
      const h = fds.get(fd);
      let total = 0;
      if (h) {
        for (let i = 0; i < count; i++) {
          const [ptr, len] = iov(iovs, i);
          const n = Math.min(len, Math.max(0, h.entry.size - h.pos));
          if (n > 0) { bytes(ptr, n).set(h.entry.data.subarray(h.pos, h.pos + n)); h.pos += n; total += n; }
          if (n < len) break;
        }
      } else if (fd !== 0) return EBADF;                   /* stdin: input comes by c3_web_input */
      view().setUint32(nPtr, total, true);
      return 0;
    },
    fd_seek(fd, offset, whence, newPtr) {
      const h = fds.get(fd);
      if (!h) return EBADF;
      const off = Number(offset);
      const next = whence === 0 ? off : whence === 1 ? h.pos + off : whence === 2 ? h.entry.size + off : -1;
      if (next < 0) return EINVAL;
      h.pos = next;
      view().setBigUint64(newPtr, BigInt(next), true);
      return 0;
    },
    fd_write(fd, iovs, count, nPtr) {
      let total = 0;
      const h = fds.get(fd);
      if (!h && fd !== 1 && fd !== 2) return EBADF;
      for (let i = 0; i < count; i++) {
        const [ptr, len] = iov(iovs, i);
        const b = bytes(ptr, len);
        if (!h) {
          outBuf += outDecoder.decode(b, { stream: true });
        } else {
          if (h.append) h.pos = h.entry.size;
          const end = h.pos + len;
          if (end > h.entry.data.length) {
            const g = new Uint8Array(Math.max(end, h.entry.data.length * 2));
            g.set(h.entry.data.subarray(0, h.entry.size));
            h.entry.data = g;
          }
          h.entry.data.set(b, h.pos);
          h.pos = end;
          if (end > h.entry.size) h.entry.size = end;
        }
        total += len;
      }
      if (outBuf.length > 4096) flush();
      view().setUint32(nPtr, total, true);
      return 0;
    },
    fd_close(fd) {
      if (fds.delete(fd)) return 0;
      return fd <= 3 ? 0 : EBADF;
    },
    proc_exit(code) { throw new ProcExit(code); }
  };
}

function finish(code, message) {
  running = false;
  if (timer) clearTimeout(timer);
  timer = null;
  flush();
  postMessage({ type: "done", code, message });
}

/* runs a call into the module; false when the app ended */
function guarded(fn) {
  try {
    fn();
    return true;
  } catch (e) {
    if (e instanceof ProcExit) finish(e.code, "Stopped (exit " + e.code + ").");
    else finish(1, "Error: " + (e && e.message ? e.message : String(e)));
    return false;
  }
}

function sendInput(u8) {
  const p = exports.c3_web_alloc(u8.length);
  bytes(p, u8.length).set(u8);
  exports.c3_web_input(p, u8.length);           /* the buffer is copied; a few bytes leak */
}

function tick() {
  timer = null;
  if (!running) return;
  const now = performance.now();
  let ms = Math.round((now - lastWall) * speed);
  lastWall = now;
  if (ms < 1) ms = 1;
  if (ms > 250 * Math.max(1, speed)) ms = Math.round(250 * Math.max(1, speed));
  let r = 1;
  const ok = guarded(() => {
    while (pendingInput.length) sendInput(pendingInput.shift());
    r = exports.c3_web_run(ms);
  });
  if (!ok) return;
  flush();
  postMessage({ type: "time", ms: exports.c3_web_time_ms() });
  if (r === 0) { finish(exports.c3_web_exit_code(), "Finished (exit " + exports.c3_web_exit_code() + ")."); return; }
  timer = setTimeout(tick, 10);
}

async function start({ wasmUrl = "c3_interp.wasm", files, args, speed: sp = 1 }) {
  const fs = new Map();
  for (const [name, buf] of Object.entries(files)) {
    const u8 = new Uint8Array(buf);
    fs.set(name, { data: u8, size: u8.length });
  }
  const mod = await WebAssembly.compile(await (await fetch(wasmUrl)).arrayBuffer());
  inst = await WebAssembly.instantiate(mod, {
    wasi_snapshot_preview1: makeWasi(fs),
    c3web: {
      gpio_changed(pin, out, value) { postMessage({ type: "gpio", pin, out, value }); },
      gpio_read(pin) { return pinLevels.has(pin) ? pinLevels.get(pin) : -1; },
      pwm_changed(pin, freq, duty) { postMessage({ type: "pwm", pin, freq, duty }); },
      adc_read(pin) { return adcLevels.has(pin) ? adcLevels.get(pin) : -1; }
    }
  });
  exports = inst.exports;
  memory = exports.memory;
  speed = sp;
  let rc = 0;
  const ok = guarded(() => {
    exports._initialize();
    const words = encoder.encode(args.join("\0") + "\0");
    const p = exports.c3_web_alloc(words.length);
    bytes(p, words.length).set(words);
    rc = exports.c3_web_start(p, words.length);
  });
  if (!ok) return;
  if (rc !== 0) { finish(rc, "Could not start (exit " + rc + ")."); return; }
  running = true;
  lastWall = performance.now();
  flush();
  timer = setTimeout(tick, 0);
}

onmessage = ({ data }) => {
  if (data.type === "start") {
    start(data).catch((e) => finish(1, "Error: " + (e && e.message ? e.message : String(e))));
  } else if (data.type === "input") {
    pendingInput.push(data.bytes);
    if (running && !timer) timer = setTimeout(tick, 0);
  } else if (data.type === "adc") {
    adcLevels.set(data.pin, Math.max(0, Math.min(3300, data.mv | 0)));
  } else if (data.type === "pin") {
    pinLevels.set(data.pin, data.value ? 1 : 0);
  } else if (data.type === "speed") {
    speed = data.value;
  } else if (data.type === "stop") {        /* the page terminates the worker instead */
    running = false;
    if (timer) clearTimeout(timer);
    timer = null;
  }
};
