# Third-Party Notices & Research References

BlockSeen is an independent, clean-room Chrome Manifest V3 extension written from scratch with zero third-party runtime or build npm dependencies.

During protocol and compatibility research (`2026-12-01`), the following public sources were inspected:

1. **Ghostify (`Hendrizzzz/ghostify`)** — MIT License (`Copyright (c) 2026 Hendrizzzz`)
   - Repository: `https://github.com/Hendrizzzz/ghostify`
   - Inspected revisions: tag `v2.1.1` (`86d7471`), status verification commit `02256c0` (`2026-11-15`), commit `57668643de39cadefb907f5357f8e86e145a01f5` (`v2.3.0` core), and `HEAD` `e1ced81`.
   - Used as compatibility research for Meta module names (`LSOptimisticMarkThreadReadV2`, `LSIssueNewTask`, `MAWMarkThreadAsRead*`, `MAWBridgeTypingIndicatorSenderId`), verification reports (`issue-259.md`, `facebook-unread-indicators.md`), and proxy-frame race limitations.
   - Ghostify's MIT license notice is reproduced below for completeness where architectural concepts overlap:

   ```text
   MIT License
   Copyright (c) 2026 Hendrizzzz

   Permission is hereby granted, free of charge, to any person obtaining a copy
   of this software and associated documentation files (the "Software"), to deal
   in the Software without restriction, including without limitation the rights
   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   copies of the Software, and to permit persons to whom the Software is
   furnished to do so, subject to the following conditions:

   The above copyright notice and this permission notice shall be included in all
   copies or substantial portions of the Software.

   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   SOFTWARE.
   ```

2. **`mautrix/meta`** — AGPL-3.0 (Protocol Documentation Reference Only; No Code Copied)
   - Repository: `https://github.com/mautrix/meta` (`13c9976cfaca13dfbd583ce4aba36568aaf174e4`)
   - Consulted solely to understand Meta's wire protocol separation between Lightspeed task labels (`ThreadMarkRead = "21"`, `SendMessageTask = "46"`, `sync_group = 1 / 95 / 104`) and WhatsApp-backed E2EE read receipts (`E2EEClient.MarkRead`). Zero code was copied or adapted from `mautrix/meta`.

3. **Historical Gist (`beebeo/41a9224d7d2eb701bf424809c885d8e9`)** — Anti-Pattern Analysis Only
   - Consulted solely to document why rewriting `thread_id` to fake/own account IDs and applying regex to `String.fromCharCode` binary MQTT frames corrupts MQTT remaining-length varints, leaks mixed batches, and misses E2EE/MAW paths. Zero code was used.

## Fonts (project website only)

The product and privacy pages in `docs/` self-host **Archivo** (variable, Latin subset, from `@fontsource-variable/archivo`), licensed under the SIL Open Font License 1.1. Copyright 2020 The Archivo Project Authors (`https://github.com/Omnibus-Type/Archivo`). The licence text is at `docs/assets/fonts/Archivo-OFL.txt`. The font is not part of the extension package; the popup uses system fonts.
