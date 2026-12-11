import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { initPopup } from "../src/popup/popup.js";
import { STORAGE_KEYS } from "../src/shared/constants.js";
import {
    bootBackgroundInVm,
    createFakeChromeEnv,
    createSimulatedPage,
    FakeEvent,
    FakeEventTarget,
} from "./helpers/vm-harness.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createMiniPopupDom() {
    class MiniElement extends FakeEventTarget {
        constructor(tagName, id = "") {
            super();
            this.tagName = tagName.toUpperCase();
            this.id = id;
            this.className = "";
            this.textContent = "";
            this.innerHTML = "";
            this.checked = false;
            this.disabled = false;
            this.hidden = false;
            this.dataset = {};
            this.style = {};
            this.attributes = {};
            this.children = [];
            this.parentElement = null;
            this._classes = new Set();
            this.classList = {
                toggle: (cls, force) => {
                    const add = force !== undefined ? Boolean(force) : !this._classes.has(cls);
                    if (add) this._classes.add(cls);
                    else this._classes.delete(cls);
                },
                contains: (cls) => this._classes.has(cls),
            };
        }
        setAttribute(name, value) {
            this.attributes[name] = String(value);
        }
        append(...nodes) {
            for (const n of nodes) {
                if (typeof n === "string") {
                    this.textContent += n;
                } else {
                    this.appendChild(n);
                    this.textContent += n.textContent || "";
                }
            }
        }
        appendChild(node) {
            node.parentElement = this;
            this.children.push(node);
            return node;
        }
        replaceChildren() {
            this.children = [];
            this.textContent = "";
        }
        closest(selector) {
            if (selector === ".control-row") return this.parentElement;
            return null;
        }
    }

    const byId = new Map();
    const make = (tag, id) => {
        const el = new MiniElement(tag, id);
        if (id) byId.set(id, el);
        return el;
    };

    make("p", "versionLabel");
    make("span", "statusDot");
    make("span", "statusPill");
    make("span", "statusBadge");
    make("section", "statusCard");
    make("div", "statusTitle");
    make("p", "statusDetail");
    make("button", "btnLang");
    make("button", "btnTheme");
    make("button", "tabFacebook");
    make("button", "tabInstagram");
    make("button", "tabTikTok");
    make("span", "dotFacebook");
    make("span", "dotInstagram");
    make("span", "dotTikTok");
    make("div", "platformCard");
    make("span", "platformCardTitle");
    make("span", "platformActiveCount");
    make("div", "subControlsGroup");
    make("span", "subControlsPaused");
    make("span", "labelHideSeen");
    make("span", "hintHideSeen");
    make("span", "hintFocusGuard");
    make("span", "hintPreserveUnread");

    for (const id of [
        "toggleHideSeen",
        "toggleBlockStoryView",
        "toggleBlockTyping",
        "toggleBlockOnlineStatus",
        "toggleFocusGuard",
        "togglePreserveUnread",
    ]) {
        const row = make("label", "");
        row.className = "control-row";
        const input = make("input", id);
        row.appendChild(input);
    }

    make("span", "diagTotalBadge");
    make("div", "hookHealthGrid");
    make("div", "counterList");
    make("code", "moduleList");
    make("button", "btnRefreshDiag");
    make("button", "btnResetCounters");

    const documentElement = new MiniElement("html");

    return {
        byId,
        documentElement,
        getElementById(id) {
            return byId.get(id) || null;
        },
        createElement(tag) {
            return new MiniElement(tag);
        },
    };
}

test("Popup HTML includes v0.2.0 privacy shields (excluding per-chat Let-Seen-through) and controller renders honest status & persists toggles", async () => {
    const popupHtml = fs.readFileSync(
        path.join(ROOT, "dist", "popup", "popup.html"),
        "utf8",
    );
    assert.ok(
        !/let\s+seen\s+through/i.test(popupHtml),
        "popup must not include per-chat 'Let Seen through' feature",
    );
    assert.ok(
        popupHtml.includes("toggleBlockStoryView") &&
            popupHtml.includes("toggleBlockTyping") &&
            popupHtml.includes("toggleBlockOnlineStatus"),
        "popup must include Story/Reel, Typing, and Online status controls",
    );

    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);
    chromeEnv.triggerInstalled();
    await sleep(20);

    // Pre-existing Messenger tab opened BEFORE extension install -> NEEDS_RELOAD!
    chromeEnv.setTab({
        id: 5,
        url: "https://www.messenger.com/t/777",
        active: true,
    });

    const dom = createMiniPopupDom();
    initPopup(dom, popupChrome);
    await sleep(40);

    assert.equal(
        dom.byId.get("versionLabel").textContent,
        "v0.2.0",
    );
    assert.equal(dom.byId.get("statusBadge").textContent, "RLD");
    assert.match(dom.byId.get("statusTitle").textContent, /Reload tab required/);

    // Now simulate reloading Tab 5 with content scripts active
    const page = createSimulatedPage({
        url: "https://www.messenger.com/t/777",
        chromeEnv,
        tabId: 5,
        frameId: 0,
    });
    page.defineAndInstantiateModule("LSSendReadReceipt", [], {}, (_g, _r1, _r2, _r3, m) => {
        m.exports.default = () => {};
    });
    await sleep(160);

    // Click Refresh in popup
    dom.byId.get("btnRefreshDiag").dispatchEvent(new FakeEvent("click"));
    await sleep(40);

    assert.equal(dom.byId.get("statusBadge").textContent, "ON");
    assert.match(
        dom.byId.get("statusTitle").textContent,
        /Verified for tested configuration/,
    );

    // Toggle Hide Seen OFF in popup -> persists to storage and updates status to Disabled
    const hideSeenInput = dom.byId.get("toggleHideSeen");
    hideSeenInput.checked = false;
    hideSeenInput.dispatchEvent(new FakeEvent("change"));
    await sleep(50);

    assert.equal(chromeEnv.localStore[STORAGE_KEYS.SETTINGS].hideSeen, false);
    assert.equal(dom.byId.get("statusBadge").textContent, "OFF");
    assert.equal(dom.byId.get("statusTitle").textContent, "Disabled");
    assert.equal(dom.byId.get("subControlsGroup").classList.contains("is-paused"), true);
    assert.equal(dom.byId.get("subControlsPaused").hidden, false);
    assert.match(dom.byId.get("hintHideSeen").textContent, /OFF:/);
    assert.match(dom.byId.get("hintFocusGuard").textContent, /Paused/);

    // Switch popup language to Vietnamese -> updates status, labels, hints, and flag icon
    dom.byId.get("btnLang").dispatchEvent(new FakeEvent("click"));
    assert.equal(dom.documentElement.lang, "vi");
    assert.equal(dom.byId.get("statusTitle").textContent, "Đang tắt");
    assert.match(dom.byId.get("labelHideSeen").textContent, /Đã xem/);
    assert.match(dom.byId.get("hintHideSeen").textContent, /Đang tắt:/);
    assert.match(dom.byId.get("btnLang").innerHTML, /<svg/);

    // Switch popup theme -> toggles dark/light dataset and sun/moon icon
    dom.byId.get("btnTheme").dispatchEvent(new FakeEvent("click"));
    assert.equal(dom.documentElement.dataset.theme, "dark");
    assert.match(dom.byId.get("btnTheme").innerHTML, /<circle/);
    dom.byId.get("btnTheme").dispatchEvent(new FakeEvent("click"));
    assert.equal(dom.documentElement.dataset.theme, "light");

    // Switch to Instagram tab -> hides Facebook-only Messenger options and persists independently
    dom.byId.get("tabInstagram").dispatchEvent(new FakeEvent("click"));
    assert.equal(dom.byId.get("platformCardTitle").textContent, "Instagram");
    assert.equal(dom.byId.get("subControlsGroup").hidden, true);
    assert.equal(dom.byId.get("toggleHideSeen").checked, true, "Instagram hideSeen stays ON while Facebook hideSeen is OFF");

    const igStoryToggle = dom.byId.get("toggleBlockStoryView");
    igStoryToggle.checked = true;
    igStoryToggle.dispatchEvent(new FakeEvent("change"));
    await sleep(40);
    assert.equal(chromeEnv.localStore[STORAGE_KEYS.SETTINGS].platforms.instagram.blockStoryView, true);
    assert.equal(chromeEnv.localStore[STORAGE_KEYS.SETTINGS].platforms.facebook.blockStoryView, false);
    assert.equal(chromeEnv.localStore[STORAGE_KEYS.SETTINGS].platforms.tiktok.blockStoryView, false);
});

test("Handles late window.__d assignment, SPA route transitions, WebSocket reconnects, and module re-definitions", async () => {
    // 1. Late `window.__d` bootloader assignment AFTER `document_start`
    const page = createSimulatedPage({
        url: "https://www.messenger.com/t/101",
    });
    const lateModules = new Map();
    page.win.__d = function lateBootloaderDefine(name, deps, factory) {
        lateModules.set(name, { deps, factory });
    };

    let sentReceipts = 0;
    page.win.__d("LSSendReadReceipt", [], (_g, _r1, _r2, _r3, m) => {
        m.exports.default = () => {
            sentReceipts += 1;
        };
    });
    const modObj = { exports: {} };
    lateModules.get("LSSendReadReceipt").factory(
        globalThis,
        () => {},
        () => {},
        () => {},
        modObj,
        modObj.exports,
    );
    modObj.exports.default();
    assert.equal(sentReceipts, 0, "late-assigned window.__d still wraps outgoing receipt modules");

    // 2. SPA navigation `/t/101` -> `/requests/t/202` -> `/e2ee/t/303`
    page.navigate("https://www.messenger.com/requests/t/202");
    modObj.exports.default();
    assert.equal(sentReceipts, 1, "SPA navigation to Message Requests allows native behavior");

    page.navigate("https://www.messenger.com/e2ee/t/303");
    modObj.exports.default();
    assert.equal(sentReceipts, 1, "SPA navigation to E2EE conversation resumes protection immediately");

    // 3. WebSocket reconnect: second socket created after network drop is still protected
    const ws1 = new page.win.WebSocket("wss://edge-chat.messenger.com/chat?attempt=1");
    const ws2 = new page.win.WebSocket("wss://edge-chat.messenger.com/chat?attempt=2");
    const pureSeenFrame = JSON.stringify({
        issue_new_task: true,
        tasks: [
            {
                label: "21",
                payload: JSON.stringify({
                    thread_id: 303,
                    last_read_watermark_ts: 1780070888000,
                    sync_group: 95,
                }),
            },
        ],
    });
    ws1.send(pureSeenFrame);
    ws2.send(pureSeenFrame);
    assert.equal(ws1.sent.length, 0);
    assert.equal(ws2.sent.length, 0, "reconnected WebSocket remains protected");
});
