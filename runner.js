"use strict";
/* runner.js - the page: firmware choice, a small terminal on UART0, the GPIO
   board, and the worker (c3-worker.js) that runs c3_interp.wasm. */

/* mode "raw": every key goes to the firmware, which echoes and edits the
   line itself (MicroPython).  mode "line": the page edits and echoes a line
   and sends it on Enter (Lua, mirb and C apps read lines with no echo). */
const APPS = {
  micropython: {
    label: "MicroPython 1.29.0 REPL",
    files: { "app.elf": "apps/micropython.elf", "partitions.bin": "apps/partitions.bin" },
    args: ["--flash-mb", "4", "--partitions", "partitions.bin"],
    mode: "raw",
    hint: "The official esp32 port, unchanged. Try machine.Pin(8, machine.Pin.OUT).on(), or pick an example and press Send script: the button/LED demo (SWITCH off: blink, BUTTON toggles LED3 by interrupt; SWITCH on: reaction game) or the PWM dimmer (the POT slider sets the LED's brightness). Ctrl-C stops. Files you write live in the emulated flash until you stop.",
    scripts: {
      "Button + LED demo": "# Button + LED demo for the c3_interp board\n#   SWITCH off: LED blinks; each BUTTON press toggles LED3 (via an interrupt)\n#   SWITCH on:  reaction game - press BUTTON as soon as LED2 lights\n#   Ctrl-C stops\nimport machine, time, random\n\nled  = machine.Pin(8, machine.Pin.OUT)\nled2 = machine.Pin(2, machine.Pin.OUT)\nled3 = machine.Pin(3, machine.Pin.OUT)\nbtn  = machine.Pin(9, machine.Pin.IN)\nsw   = machine.Pin(4, machine.Pin.IN)\n\npresses = 0\ndef on_press(pin):\n    global presses\n    presses += 1\n    led3.value(not led3.value())\n\nirq = btn.irq(trigger=machine.Pin.IRQ_RISING, handler=on_press)\n\ndef reaction():\n    led.off()\n    print(\"get ready...\")\n    time.sleep_ms(random.randint(1000, 3000))\n    if btn.value():\n        print(\"too early!\")\n        return\n    led2.on()\n    t0 = time.ticks_ms()\n    while not btn.value():\n        if time.ticks_diff(time.ticks_ms(), t0) > 3000:\n            led2.off()\n            print(\"too slow\")\n            return\n        time.sleep_ms(1)\n    led2.off()\n    print(\"reaction:\", time.ticks_diff(time.ticks_ms(), t0), \"ms\")\n    while btn.value():\n        time.sleep_ms(10)\n\nprint(\"SWITCH off: blink + BUTTON toggles LED3; SWITCH on: reaction game\")\ntry:\n    while True:\n        if sw.value():\n            reaction()\n        else:\n            led.value(not led.value())\n            time.sleep_ms(300)\nexcept KeyboardInterrupt:\n    for p in (led, led2, led3):\n        p.off()\n    print(\"stopped after\", presses, \"button presses\")\n",
      "PWM dimmer (POT slider -> LED)": "# PWM dimmer for the c3_interp board\n#   POT slider (GPIO1, ADC) sets the LED's brightness; LED2 breathes\n#   Ctrl-C stops\nimport machine, time\n\npot  = machine.ADC(machine.Pin(1), atten=machine.ADC.ATTN_11DB)   # 0 - about 2.8 V\nled  = machine.PWM(machine.Pin(8), freq=1000, duty_u16=0)\nled2 = machine.PWM(machine.Pin(2), freq=1000, duty_u16=0)\n\nprint(\"move the POT slider; Ctrl-C stops\")\nlast = -1000\ni = 0\ntry:\n    while True:\n        led.duty_u16(pot.read_u16())\n        b = i % 40\n        b = b if b < 20 else 40 - b\n        led2.duty_u16(b * b * 163)            # 0 .. 65200, eased\n        mv = pot.read_uv() // 1000\n        if abs(mv - last) >= 100:\n            print(\"POT\", mv, \"mV -> LED\", pot.read_u16() * 100 // 65535, \"%\")\n            last = mv\n        i += 1\n        time.sleep_ms(50)\nexcept KeyboardInterrupt:\n    led.deinit()\n    led2.deinit()\n    print(\"stopped\")\n"
    }
  },
  lua: {
    label: "Lua 5.4.7 (lua -i)",
    files: { "app.elf": "apps/t_lua.elf" },
    args: [],
    mode: "line",
    hint: "The standard Lua interpreter, unchanged, on the C3's console.",
    script: "function fib(n) if n < 2 then return n end return fib(n-1) + fib(n-2) end\nfor i = 1, 25 do io.write(fib(i), \" \") end print()\nprint(string.format(\"%.10f\", math.pi), 2^63, math.maxinteger)\n"
  },
  mruby: {
    label: "mruby 3.4.0 (mirb)",
    files: { "app.elf": "apps/t_mruby.elf" },
    args: [],
    mode: "line",
    hint: "mruby's interactive shell, unchanged, with the stdlib, math and metaprogramming gems.",
    script: "(1..10).map { |i| i * i }\nclass Dog; def speak = \"Woof\"; end\nDog.new.speak\n2 ** 100\n"
  },
  rpgle: {
    label: "RPGLE: board demo (abasic -> C -> ESP-IDF)",
    files: { "app.elf": "apps/rpgle_demo.elf" },
    args: [],
    mode: "line",
    hint: "An RPGLE program, compiled to C by the abasic compiler and built with ESP-IDF into C3 firmware. The POT slider sets the LED's brightness (PWM), holding BUTTON lights LED2, and SWITCH on makes LED3 blink. It prints a line whenever something changes; Stop ends it. Its pin calls are dcl-pr ExtProc prototypes from a GPIO copybook.",
    source: { "c3demo.rpgle": "apps/c3demo.rpgle.txt", "GPIO copybook": "apps/GPIO.rpgle.txt" },
    script: ""
  },
  button: {
    label: "C app: wait for the button (t_button)",
    files: { "app.elf": "apps/t_button.elf" },
    args: [],
    mode: "line",
    hint: "An ESP-IDF C test app: polls GPIO9 for 10 s; press BUTTON and the LED on GPIO8 lights.",
    script: ""
  },
  isr: {
    label: "C app: GPIO interrupts (t_isr)",
    files: { "app.elf": "apps/t_isr.elf" },
    args: [],
    mode: "line",
    hint: "An ESP-IDF C test app: a GPIO interrupt on GPIO9 edges, handled by IDF's ISR service. Press BUTTON a few times within a second or so.",
    script: ""
  }
};

const BOARD = {
  board: "C3WEB",
  backend: { type: "js" },
  pins: [
    { pin: 8, name: "LED", dir: "out" },
    { pin: 2, name: "LED2", dir: "out" },
    { pin: 3, name: "LED3", dir: "out" },
    { pin: 9, name: "BUTTON", dir: "in", initial: 0 },
    { pin: 4, name: "SWITCH", dir: "in", initial: 0 },
    { pin: 1, name: "POT", dir: "in", mv: 1650 }
  ]
};

const $ = (id) => document.getElementById(id);
const appSel = $("app"), speedSel = $("speed"), runBtn = $("run"), stopBtn = $("stop"), ctrlcBtn = $("ctrlc");
const statusEl = $("status"), clockEl = $("clock"), termEl = $("term"), pinsEl = $("pins");
const scriptEl = $("script"), sendBtn = $("send"), exampleSel = $("example");

let worker = null, app = null, lineBuf = "";
const encoder = new TextEncoder();
const cache = new Map();

for (const [k, a] of Object.entries(APPS)) {
  const o = document.createElement("option");
  o.value = k; o.textContent = a.label;
  appSel.append(o);
}

/* ---- terminal: lines + cursor; handles CR, LF, BS, ESC[K, ESC[nD/C ---- */
const term = { lines: [""], row: 0, col: 0, esc: null };
function termPut(ch) {
  let line = term.lines[term.row];
  if (line.length < term.col) line = line.padEnd(term.col);
  term.lines[term.row] = line.slice(0, term.col) + ch + line.slice(term.col + 1);
  term.col++;
}
function termWrite(text) {
  for (const ch of text) {
    if (term.esc !== null) {
      term.esc += ch;
      if (/[A-Za-z]/.test(ch)) {
        const m = /^\[(\d*)([A-Za-z])$/.exec(term.esc);
        if (m) {
          const n = m[1] ? parseInt(m[1], 10) : 1;
          if (m[2] === "K") term.lines[term.row] = term.lines[term.row].slice(0, term.col);
          else if (m[2] === "D") term.col = Math.max(0, term.col - n);
          else if (m[2] === "C") term.col += n;
        }
        term.esc = null;
      } else if (term.esc.length > 12) term.esc = null;
      continue;
    }
    if (ch === "\x1b") term.esc = "";
    else if (ch === "\r") term.col = 0;
    else if (ch === "\n") { term.row++; term.col = 0; if (term.row >= term.lines.length) term.lines.push(""); }
    else if (ch === "\b") term.col = Math.max(0, term.col - 1);
    else if (ch === "\x07") { /* bell */ }
    else termPut(ch);
  }
  if (term.lines.length > 2000) { const d = term.lines.length - 2000; term.lines.splice(0, d); term.row -= d; }
  render();
}
function render() {
  const before = term.lines.slice(0, term.row).join("\n");
  let line = term.lines[term.row];
  if (app && app.mode === "line") line += lineBuf;
  const col = app && app.mode === "line" ? line.length : term.col;
  const cur = line[col] || " ";
  const atEnd = termEl.scrollTop + termEl.clientHeight >= termEl.scrollHeight - 30;
  termEl.textContent = "";
  termEl.append(before + (term.row ? "\n" : "") + line.slice(0, col));
  const c = document.createElement("span"); c.className = "cur"; c.textContent = cur;
  termEl.append(c, line.slice(col + 1) + "\n" + term.lines.slice(term.row + 1).join("\n"));
  if (atEnd) termEl.scrollTop = termEl.scrollHeight;
}
function termClear() { term.lines = [""]; term.row = 0; term.col = 0; term.esc = null; lineBuf = ""; render(); }

/* ---- board ---- */
const pinEls = new Map();
function buildBoard() {
  pinsEl.textContent = "";
  for (const p of BOARD.pins) {
    const div = document.createElement("div"); div.className = "pin " + p.dir;
    const led = document.createElement("span"); led.className = p.dir === "in" ? "lvl" : "led";
    const name = document.createElement("span"); name.className = "name"; name.textContent = "GPIO" + p.pin + " " + p.name;
    div.append(led, name);
    const st = { led, level: p.initial || 0, p };
    if (p.dir === "out") {
      st.info = document.createElement("span"); st.info.className = "pwm"; div.append(st.info);
    } else if (p.mv !== undefined) {
      /* analog input (ADC): a slider in millivolts; digital reads see >= 1.65 V as high */
      st.mv = p.mv; st.level = p.mv >= 1650 ? 1 : 0;
      const r = document.createElement("input"); r.type = "range"; r.min = 0; r.max = 3300; r.step = 10; r.value = p.mv;
      r.setAttribute("aria-label", p.name + " millivolts");
      st.info = document.createElement("span"); st.info.className = "pwm";
      r.addEventListener("input", () => {
        st.mv = Number(r.value); st.level = st.mv >= 1650 ? 1 : 0; showPin(st);
        sendAdc(p.pin, st.mv); sendPin(p.pin, st.level);
      });
      div.append(r, st.info);
    } else if (p.dir === "in") {
      const b = document.createElement("button"); b.type = "button";
      if (p.name === "BUTTON") {
        b.textContent = "press";
        const set = (v) => { st.level = v; b.classList.toggle("down", !!v); showPin(st); sendPin(p.pin, v); };
        b.addEventListener("pointerdown", (e) => { e.preventDefault(); set(1); });
        for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => { if (st.level) set(0); });
      } else {
        b.textContent = "off";
        b.addEventListener("click", () => { st.level ^= 1; b.textContent = st.level ? "on" : "off"; b.classList.toggle("down", !!st.level); showPin(st); sendPin(p.pin, st.level); });
      }
      div.append(b);
    }
    pinsEl.append(div);
    pinEls.set(p.pin, st);
    showPin(st);
  }
}
function showPin(st) {
  if (st.p.dir === "in") {
    if (st.mv !== undefined) { st.led.classList.add("high"); st.led.textContent = "ADC"; st.info.textContent = (st.mv / 1000).toFixed(2) + " V"; return; }
    st.led.classList.toggle("high", !!st.level); st.led.textContent = st.level ? "HIGH" : "LOW";
    return;
  }
  if (st.duty !== undefined) {                     /* PWM: brightness follows the duty */
    const d = st.duty / 10000;
    st.led.classList.toggle("on", d > 0);
    st.led.style.opacity = d > 0 ? String(0.25 + 0.75 * Math.sqrt(d)) : "";
    st.info.textContent = "PWM " + (st.duty / 100).toFixed(1) + "% @ " + st.freq + " Hz";
  } else {
    st.led.classList.toggle("on", !!st.level);
    st.led.style.opacity = "";
    st.info.textContent = "";
  }
}
function sendAdc(pin, mv) { if (worker) worker.postMessage({ type: "adc", pin, mv }); }
function pwmChanged(pin, freq, duty) {
  const st = pinEls.get(pin);
  if (!st || st.p.dir !== "out") return;
  st.duty = duty; st.freq = freq;
  showPin(st);
}
function sendPin(pin, v) { if (worker) worker.postMessage({ type: "pin", pin, value: v }); }
function gpioChanged(pin, out, value) {
  const st = pinEls.get(pin);
  if (!st || st.p.dir !== "out") return;
  st.level = out ? value : 0;
  st.duty = undefined;
  showPin(st);
}

/* ---- running ---- */
async function fetchBytes(url) {
  if (!cache.has(url)) {
    cache.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error("cannot fetch " + url + " (" + r.status + ")");
      return r.arrayBuffer();
    }));
  }
  return (await cache.get(url)).slice(0);
}

function setRunning(on, msg) {
  runBtn.disabled = on; stopBtn.disabled = !on; ctrlcBtn.disabled = !on || app.mode !== "raw";
  sendBtn.disabled = !on || !scriptEl.value.trim();
  appSel.disabled = on;
  if (msg) statusEl.textContent = msg;
}

function stop(msg) {
  if (worker) worker.terminate();
  worker = null;
  setRunning(false, msg);
}

async function run() {
  app = APPS[appSel.value];
  termClear();
  buildBoard();
  setRunning(true, "Loading " + app.label + "...");
  try {
    const files = { "rom.elf": await fetchBytes("apps/esp32c3_rev3_rom.elf"),
                    "board.json": encoder.encode(JSON.stringify(BOARD)).buffer };
    for (const [name, url] of Object.entries(app.files)) files[name] = await fetchBytes(url);
    worker = new Worker("c3-worker.js");
    worker.onmessage = ({ data }) => {
      if (data.type === "output") termWrite(data.text);
      else if (data.type === "gpio") gpioChanged(data.pin, data.out, data.value);
      else if (data.type === "pwm") pwmChanged(data.pin, data.freq, data.duty);
      else if (data.type === "time") clockEl.textContent = "t = " + (data.ms / 1000).toFixed(2) + " s";
      else if (data.type === "done") stop(data.message);
    };
    worker.onerror = (e) => { e.preventDefault(); stop("Error: " + e.message); };
    for (const st of pinEls.values()) if (st.p.dir === "in") { sendPin(st.p.pin, st.level); if (st.mv !== undefined) sendAdc(st.p.pin, st.mv); }
    const args = ["--rom", "rom.elf", "--gpio", "board.json", ...app.args, "app.elf"];
    worker.postMessage({ type: "start", files, args, speed: Number(speedSel.value) },
                       Object.values(files));
    statusEl.textContent = "Running " + app.label + ".";
    if (!scriptEl.value.trim()) fillExamples(app);
    sendBtn.disabled = !scriptEl.value.trim();
    $("modehint").textContent = app.mode === "raw" ? "Keys go straight to MicroPython (Tab completes, Ctrl-C interrupts)."
                                                  : "Lines are sent on Enter.";
    termEl.focus();
  } catch (e) {
    stop("Error: " + e.message);
  }
}

function sendBytes(s) { if (worker) worker.postMessage({ type: "input", bytes: encoder.encode(s) }); }

termEl.addEventListener("keydown", (e) => {
  if (!worker || !app || e.metaKey) return;
  let s = null;
  if (e.ctrlKey && e.key.length === 1) {
    const c = e.key.toUpperCase().charCodeAt(0);
    if (c >= 64 && c < 96) s = String.fromCharCode(c - 64);
    if (e.key === "v") return;                         /* let paste happen */
  } else if (e.key === "Enter") s = "\r";
  else if (e.key === "Backspace") s = "\x7f";
  else if (e.key === "Tab") s = "\t";
  else if (e.key === "ArrowUp") s = "\x1b[A";
  else if (e.key === "ArrowDown") s = "\x1b[B";
  else if (e.key === "ArrowLeft") s = "\x1b[D";
  else if (e.key === "ArrowRight") s = "\x1b[C";
  else if (e.key.length === 1) s = e.key;
  if (s === null) return;
  e.preventDefault();
  if (app.mode === "raw") { sendBytes(s); return; }
  if (s === "\r") { termWrite(lineBuf + "\r\n"); sendBytes(lineBuf + "\r"); lineBuf = ""; }
  else if (s === "\x7f") { lineBuf = lineBuf.slice(0, -1); render(); }
  else if (s.length === 1 && s >= " ") { lineBuf += s; render(); }
  else if (s === "\x03") { lineBuf = ""; termWrite("^C\r\n"); }
});
termEl.addEventListener("paste", (e) => {
  if (!worker || !app) return;
  e.preventDefault();
  const text = (e.clipboardData || window.clipboardData).getData("text");
  sendScript(text);
});

function sendScript(text) {
  if (!worker || !app) return;
  const lines = text.replace(/\r\n/g, "\n").replace(/\n+$/, "").split("\n");
  if (app.mode === "raw") {
    sendBytes("\x05" + lines.join("\r") + "\r\x04");   /* paste mode: Ctrl-E ... Ctrl-D */
  } else {
    for (const l of lines) { termWrite(l + "\r\n"); sendBytes(l + "\r"); }
  }
  termEl.focus();
}

runBtn.addEventListener("click", run);
stopBtn.addEventListener("click", () => stop("Stopped."));
ctrlcBtn.addEventListener("click", () => { sendBytes("\x03"); termEl.focus(); });
sendBtn.addEventListener("click", () => sendScript(scriptEl.value));
scriptEl.addEventListener("input", () => { sendBtn.disabled = !worker || !scriptEl.value.trim(); });
speedSel.addEventListener("change", () => { if (worker) worker.postMessage({ type: "speed", value: Number(speedSel.value) }); });
function scriptsOf(a) { return a.scripts || (a.script ? { "Example": a.script } : {}); }
function fillExamples(a) {
  const sc = scriptsOf(a);
  exampleSel.textContent = "";
  for (const k of Object.keys(sc)) { const o = document.createElement("option"); o.value = o.textContent = k; exampleSel.append(o); }
  exampleSel.hidden = Object.keys(sc).length < 2;
  scriptEl.value = Object.values(sc)[0] || "";
}
exampleSel.addEventListener("change", () => {
  scriptEl.value = scriptsOf(APPS[appSel.value])[exampleSel.value] || "";
  sendBtn.disabled = !worker || !scriptEl.value.trim();
});
function showSource(a) {
  const el = $("appsrc");
  el.textContent = "";
  if (!a.source) return;
  el.append("Source: ");
  Object.entries(a.source).forEach(([name, url], i) => {
    if (i) el.append(", ");
    const link = document.createElement("a");
    link.href = url; link.target = "_blank"; link.rel = "noopener"; link.textContent = name;
    el.append(link);
  });
}
appSel.addEventListener("change", () => { $("apphint").textContent = APPS[appSel.value].hint; showSource(APPS[appSel.value]); fillExamples(APPS[appSel.value]); });
$("apphint").textContent = APPS[appSel.value].hint;
showSource(APPS[appSel.value]);
fillExamples(APPS[appSel.value]);
buildBoard();
render();
