import assert from "node:assert/strict";
import test from "node:test";
import { validatePackage } from "../scripts/validate-package.mjs";
import {
    BUILD_VERIFICATION,
    RUNTIME_MESSAGE_TYPES,
    STORAGE_KEYS,
} from "../src/shared/constants.js";
import {
    deriveHonestStatus,
    sanitizeDiagnosticsSnapshot,
} from "../src/shared/settings.js";
import {
    bootBackgroundInVm,
    createFakeChromeEnv,
    createSimulatedPage,
} from "./helpers/vm-harness.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("End-to-end ISOLATED <-> MAIN world bridge, multi-tab sync, MAW proxy aggregation, and honest UNVERIFIED status", async () => {
    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);
    chromeEnv.triggerInstalled();
    await sleep(30);

    // Tab 10: messenger.com top frame (frameId 0) + MAW proxy child frame (frameId 2)
    const tabUrl = "https://www.messenger.com/e2ee/t/9001";
    chromeEnv.setTab({ id: 10, url: tabUrl, active: true });

    const topPage = createSimulatedPage({
        url: tabUrl,
        chromeEnv,
        tabId: 10,
        frameId: 0,
    });
    const mawProxyPage = createSimulatedPage({
        url: "https://www.fbsbx.com/maw_proxy_page/?__cci=xyz",
        isChildFrame: true,
        chromeEnv,
        tabId: 10,
        frameId: 2,
    });

    // Tab 20: second open Messenger tab to verify multi-tab live storage propagation
    const secondTabUrl = "https://www.messenger.com/t/9002";
    chromeEnv.setTab({ id: 20, url: secondTabUrl, active: false });
    const secondPage = createSimulatedPage({
        url: secondTabUrl,
        chromeEnv,
        tabId: 20,
        frameId: 0,
    });

    // Register a module on topPage so `moduleDefinitionsObserved` becomes true
    topPage.defineAndInstantiateModule(
        "LSSendReadReceipt",
        [],
        {},
        (_g, _r1, _r2, _r3, _m, exportsObj) => {
            exportsObj.default = () => "sent";
        },
    );
    topPage.registeredModules.get("LSSendReadReceipt").instance.exports.default();

    // Trigger an E2EE read suppression in the MAW proxy frame
    const mawMod = mawProxyPage.defineAndInstantiateModule(
        "MAWMarkThreadAsRead",
        [],
        {},
        (_g, _r1, _r2, _r3, moduleObj) => {
            moduleObj.exports.default = async () => "maw-sent";
        },
    );
    await mawMod.exports.default();

    await sleep(180);

    // Query consolidated tab state as the extension popup would
    const stateResp = await popupChrome.runtime.sendMessage({
        type: RUNTIME_MESSAGE_TYPES.GET_TAB_STATE,
        tabId: 10,
        tabUrl,
    });

    assert.equal(stateResp.ok, true);
    assert.equal(
        stateResp.status.code,
        "VERIFIED_FOR_CONFIG",
        "reports VERIFIED_FOR_CONFIG on user-verified messenger.com + MAW configuration",
    );
    assert.equal(stateResp.status.badgeText, "ON");
    assert.equal(stateResp.diagnostics.hasMawProxyFrame, true);
    assert.equal(stateResp.diagnostics.counters.directReadReceiptExportsBlocked, 1);
    assert.equal(stateResp.diagnostics.counters.mawProxyReadSuppressed, 1);
    assert.equal(chromeEnv.badgeState.get(10)?.text, "ON");

    // Verify ACTIVE_UNVERIFIED status is still produced when buildVerification.verified is false
    const unverifiedStatus = deriveHonestStatus({
        settings: stateResp.settings,
        tabSurface: stateResp.tabSurface,
        mergedDiagnostics: stateResp.diagnostics,
        buildVerification: { ...BUILD_VERIFICATION, verified: false, verifiedSurfaces: [] },
    });
    assert.equal(unverifiedStatus.code, "ACTIVE_UNVERIFIED");
    assert.equal(unverifiedStatus.badgeText, "UNV");

    // Live toggle OFF from popup propagates to BOTH Tab 10 and Tab 20 without reload!
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            hideSeen: false,
            focusGuard: true,
            preserveLocalUnread: false,
        },
    });
    await sleep(50);

    assert.equal(topPage.doc.hasFocus(), true, "Tab 10 restores native focus immediately");
    assert.equal(secondPage.doc.hasFocus(), true, "Tab 20 restores native focus immediately");
    assert.equal(chromeEnv.badgeState.get(10)?.text, "OFF");
});

test("Non-MAW fbsbx.com pages and unsupported hosts install zero hooks and report UNSUPPORTED", () => {
    const nonMawFbsbx = createSimulatedPage({
        url: "https://www.fbsbx.com/apps/instantgames/bundle.js",
    });
    assert.notEqual(nonMawFbsbx.win.__BLOCKSEEN_PAGE_AGENT_ACTIVE__, true);
    assert.equal(nonMawFbsbx.doc.hasFocus(), true);

    const mobileFb = createSimulatedPage({
        url: "https://m.facebook.com/messages/",
    });
    assert.notEqual(mobileFb.win.__BLOCKSEEN_PAGE_AGENT_ACTIVE__, true);

    const statusUnsupported = deriveHonestStatus({
        settings: { hideSeen: true, focusGuard: true, preserveLocalUnread: false },
        tabSurface: { id: "unsupported", supported: false, label: "Mobile Facebook (Unsupported)" },
        mergedDiagnostics: null,
        buildVerification: BUILD_VERIFICATION,
    });
    assert.equal(statusUnsupported.code, "UNSUPPORTED");
    assert.equal(statusUnsupported.badgeText, "");

    // Missing hooks never fall back to claiming Active/Protected!
    const statusDegraded = deriveHonestStatus({
        settings: { hideSeen: true, focusGuard: true, preserveLocalUnread: false },
        tabSurface: { id: "messenger", supported: true, label: "Messenger.com" },
        mergedDiagnostics: {
            frameCount: 1,
            hooks: {
                moduleLoaderHooked: false,
                messagePortBridgeHooked: true,
                webSocketHooked: true,
                fetchHooked: true,
                focusHooked: true,
            },
            counters: {},
        },
        buildVerification: BUILD_VERIFICATION,
    });
    assert.equal(statusDegraded.code, "DEGRADED");
    assert.equal(statusDegraded.badgeText, "ERR");
});

test("Cross-world security & privacy redaction: page cannot write storage or inject IDs/strings into diagnostics", async () => {
    // 1. Validate malicious diagnostic snapshot sanitization
    const hostileSnapshot = sanitizeDiagnosticsSnapshot({
        surfaceId: "messenger",
        supported: true,
        isTopFrame: true,
        readyState: "complete",
        secretMessageText: "Private chat message body!",
        threadId: "10000999888777",
        hooks: {
            moduleLoaderHooked: true,
            injectedKey: "evil",
        },
        counters: {
            preEnqueueTask21Suppressed: 4,
            wsFramesBlocked: -99,
            httpRequestsBlocked: Number.POSITIVE_INFINITY,
            leakedUserId: 10000999888777,
        },
        hookedModules: [
            "LSSendReadReceipt",
            "LSUser_10000999888777",       // rejected: >=6 digits!
            "arbitraryUserMessageText",     // rejected: lacks Meta module prefix!
            "https://evil.example/steal",   // rejected!
        ],
    });

    assert.equal(hostileSnapshot.secretMessageText, undefined);
    assert.equal(hostileSnapshot.threadId, undefined);
    assert.equal(hostileSnapshot.hooks.injectedKey, undefined);
    assert.equal(hostileSnapshot.counters.leakedUserId, undefined);
    assert.equal(hostileSnapshot.counters.preEnqueueTask21Suppressed, 4);
    assert.equal(hostileSnapshot.counters.wsFramesBlocked, 0);
    assert.equal(hostileSnapshot.counters.httpRequestsBlocked, 0);
    assert.deepEqual(hostileSnapshot.hookedModules, ["LSSendReadReceipt"]);

    // 2. Content script tab cannot impersonate extension popup to read tab state
    const chromeEnv = createFakeChromeEnv();
    bootBackgroundInVm(chromeEnv);
    const contentSenderChrome = chromeEnv.createChromeForSender({
        tab: { id: 99, url: "https://www.messenger.com/" },
        frameId: 0,
    });
    const spoofedGet = await contentSenderChrome.runtime.sendMessage({
        type: RUNTIME_MESSAGE_TYPES.GET_TAB_STATE,
        tabId: 99,
    });
    assert.equal(spoofedGet.ok, false);

    // 3. Validate unpacked dist/ package invariants
    validatePackage();
});
