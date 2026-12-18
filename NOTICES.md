# Third-party software in this page

The interpreter (`c3_interp.wasm`, `c3-worker.js`, `runner.js`, `index.html`) is
covered by `LICENSE`. The firmware the page runs, and the ESP32-C3 ROM image,
are other people's work, used under their licenses. The full texts are in
`licenses/`.

| Component | Where | License | Text |
|-----------|-------|---------|------|
| ESP32-C3 ROM image (`esp32c3_rev3_rom.elf`, esp-rom-elfs 20241011) | `apps/` | Apache-2.0, Espressif Systems | `licenses/Apache-2.0.txt` |
| ESP-IDF v5.4 (in every firmware image) | `apps/*.elf` | Apache-2.0, Espressif Systems | `licenses/Apache-2.0.txt` |
| FreeRTOS kernel (in ESP-IDF) | `apps/*.elf` | MIT, Amazon.com, Inc. | `licenses/FreeRTOS.md` |
| Mbed TLS (in ESP-IDF) | `apps/*.elf` | Apache-2.0, The Mbed TLS Contributors | `licenses/mbedtls.txt` |
| newlib C library (ESP-IDF toolchain) | `apps/*.elf` | BSD-style licenses, see https://sourceware.org/newlib/COPYING.NEWLIB | |
| MicroPython 1.29.0, unchanged (its bundled libraries, littlefs among them, are listed in its license file) | `apps/micropython.elf` | MIT, Damien P. George and others | `licenses/MicroPython.txt` |
| Lua 5.4.7, unchanged | `apps/t_lua.elf` | MIT, Lua.org, PUC-Rio | `licenses/Lua.txt` |
| mruby 3.4.0, unchanged | `apps/t_mruby.elf` | MIT, mruby developers | `licenses/mruby.txt` |

The firmware images are the unmodified upstream sources, built with ESP-IDF v5.4. The
build settings for this page are: no Bluetooth, the REPL on UART0, and software
crypto for MicroPython.
