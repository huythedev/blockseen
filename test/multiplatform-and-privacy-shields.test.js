import assert from "node:assert/strict";
import test from "node:test";
import { RUNTIME_MESSAGE_TYPES, STORAGE_KEYS } from "../src/shared/constants.js";
import { classifyUrlSurface } from "../src/shared/surface.js";
import {
    bootBackgroundInVm,
    createFakeChromeEnv,
    createSimulatedPage,
} from "./helpers/vm-harness.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("Facebook Stories/Reels, Typing Indicator, and Online Status shields block only when enabled and preserve queries & sends", async () => {
    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);
    const page = createSimulatedPage({
        url: "https://www.facebook.com/stories/123456/",
        chromeEnv,
        tabId: 30,
        frameId: 0,
    });

    assert.equal(classifyUrlSurface("https://www.facebook.com/stories/123456/").id, "facebook");
    assert.equal(classifyUrlSurface("https://www.facebook.com/stories/123456/").supported, true);

    const storySeenBody =
        "fb_api_req_friendly_name=StoriesUpdateSeenStateMutation&variables=%7B%22input%22%3A%7B%22bucket_id%22%3A%22123%22%7D%7D";
    const storyQueryBody =
        "fb_api_req_friendly_name=StoriesTrayQuery&variables=%7B%7D";

    // Default: blockStoryView is OFF -> story seen passes
    await page.win.fetch("https://www.facebook.com/api/graphql/", {
        method: "POST",
        body: storySeenBody,
    });
    assert.equal(page.fetchCalls.length, 1, "story seen passes when blockStoryView is false");

    // Enable Story, Typing, and Online shields live
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            hideSeen: true,
            blockStoryView: true,
            blockTyping: true,
            blockOnlineStatus: true,
            focusGuard: true,
            preserveLocalUnread: false,
        },
    });
    await sleep(30);

    // 1. Facebook Story seen mutation blocked, while StoriesTrayQuery still passes
    await page.win.fetch("https://www.facebook.com/api/graphql/", {
        method: "POST",
        body: storySeenBody,
    });
    assert.equal(page.fetchCalls.length, 1, "StoriesUpdateSeenStateMutation blocked");

    await page.win.fetch("https://www.facebook.com/api/graphql/", {
        method: "POST",
        body: storyQueryBody,
    });
    assert.equal(page.fetchCalls.length, 2, "StoriesTrayQuery still passes");

    // 2. Typing indicator blocked (HTTP + WS Task 3)
    await page.win.fetch("https://www.facebook.com/ajax/messaging/typ.php", {
        method: "POST",
        body: "typ=1&thread=999",
    });
    assert.equal(page.fetchCalls.length, 2, "/ajax/messaging/typ.php blocked");

    const ws = new page.win.WebSocket("wss://edge-chat.facebook.com/chat");
    ws.send(
        JSON.stringify({
            tasks: [
                {
                    label: "3",
                    payload: JSON.stringify({ thread_key: 999, is_typing: 1 }),
                },
            ],
        }),
    );
    assert.equal(ws.sent.length, 0, "Lightspeed Task 3 typing frame dropped");

    // 3. Online status blocked (Task 123 + foreground_state + presence reconnect)
    ws.send(
        JSON.stringify({
            tasks: [{ label: "123", payload: JSON.stringify({ app_state: 1 }) }],
        }),
    );
    ws.send(JSON.stringify({ inForegroundApp: true, keepAliveTimeout: 60 }));
    assert.equal(ws.sent.length, 0, "Online/foreground presence frames dropped");

    await page.win.fetch("https://www.facebook.com/ajax/presence/reconnect.php", {
        method: "POST",
        body: "reason=1",
    });
    assert.equal(page.fetchCalls.length, 2, "Presence reconnect blocked");

    // 4. Normal message send (Task 46) still passes!
    ws.send(
        JSON.stringify({
            tasks: [
                {
                    label: "46",
                    payload: JSON.stringify({
                        thread_id: 999,
                        otid: "71234567890",
                        send_type: 1,
                        text: "hello world",
                    }),
                },
            ],
        }),
    );
    assert.equal(ws.sent.length, 1, "Normal message send still passes");

    await sleep(160);
    const stateResp = await popupChrome.runtime.sendMessage({
        type: RUNTIME_MESSAGE_TYPES.GET_TAB_STATE,
        tabId: 30,
        tabUrl: "https://www.facebook.com/stories/123456/",
    });
    assert.ok(stateResp.diagnostics.counters.storyViewsBlocked >= 1);
    assert.ok(stateResp.diagnostics.counters.typingIndicatorsBlocked >= 2);
    assert.ok(stateResp.diagnostics.counters.onlineStatusBlocked >= 3);
});

test("Instagram Web blocks DM read receipts, Story/Reel views, typing indicators, and online status", async () => {
    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            hideSeen: true,
            blockStoryView: true,
            blockTyping: true,
            blockOnlineStatus: true,
            focusGuard: true,
            preserveLocalUnread: false,
        },
    });

    const page = createSimulatedPage({
        url: "https://www.instagram.com/direct/t/123456/",
        chromeEnv,
        tabId: 40,
        frameId: 0,
    });
    await sleep(30);

    assert.equal(classifyUrlSurface("https://www.instagram.com/direct/t/123456/").id, "instagram");
    assert.equal(classifyUrlSurface("https://www.instagram.com/stories/user/1/").label, "Instagram Stories");

    // 1. DM Seen blocked
    await page.win.fetch(
        "https://www.instagram.com/api/v1/direct_v2/threads/123/items/456/seen/",
        { method: "POST", body: "action=mark_seen" },
    );
    assert.equal(page.fetchCalls.length, 0, "IG direct_v2 seen blocked");

    // 2. Story/Reel seen blocked (GraphQL PolarisStoriesV3SeenMutation + REST /stories/reel/seen)
    await page.win.fetch("https://www.instagram.com/api/graphql", {
        method: "POST",
        body: "fb_api_req_friendly_name=PolarisStoriesV3SeenMutation&variables=%7B%22reelId%22%3A%221%22%7D",
    });
    await page.win.fetch("https://www.instagram.com/api/v1/stories/reel/seen", {
        method: "POST",
        body: '{"reels":{}}',
    });
    assert.equal(page.fetchCalls.length, 0, "IG story/reel seen blocked");

    // 3. Typing indicator blocked
    await page.win.fetch(
        "https://www.instagram.com/api/v1/direct_v2/threads/123/indicate_activity/",
        { method: "POST", body: "activity_status=1" },
    );
    assert.equal(page.fetchCalls.length, 0, "IG typing indicator blocked");

    // 4. Online co_presence blocked
    const ws = new page.win.WebSocket("wss://edge-chat.instagram.com/chat");
    ws.send(JSON.stringify({ type: "co_presence", inForegroundApp: true }));
    assert.equal(ws.sent.length, 0, "IG co_presence WS frame blocked");

    // 5. Normal media GET still passes
    await page.win.fetch("https://scontent.cdninstagram.com/v/reel.mp4", {
        method: "GET",
    });
    assert.equal(page.fetchCalls.length, 1, "IG media playback still passes");
});

test("TikTok Web blocks DM read receipts, Story/Profile views, typing indicators, and online status", async () => {
    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            hideSeen: true,
            blockStoryView: true,
            blockTyping: true,
            blockOnlineStatus: true,
            focusGuard: true,
            preserveLocalUnread: false,
        },
    });

    const page = createSimulatedPage({
        url: "https://www.tiktok.com/messages",
        chromeEnv,
        tabId: 50,
        frameId: 0,
    });
    await sleep(30);

    assert.equal(classifyUrlSurface("https://www.tiktok.com/messages").id, "tiktok");
    assert.equal(classifyUrlSurface("https://www.tiktok.com/messages").label, "TikTok Messages");

    // 1. DM mark_read blocked
    await page.win.fetch("https://www.tiktok.com/v1/message/mark_read", {
        method: "POST",
        body: '{"conversation_id":"0:1:2","read_index":10}',
    });
    assert.equal(page.fetchCalls.length, 0, "TikTok DM mark_read blocked");

    // 2. Story & Profile view blocked
    await page.win.fetch("https://www.tiktok.com/tiktok/story/view/", {
        method: "POST",
        body: '{"item_id":"999"}',
    });
    await page.win.fetch("https://www.tiktok.com/api/user/profile/view/", {
        method: "POST",
        body: '{"target_uid":"888"}',
    });
    assert.equal(page.fetchCalls.length, 0, "TikTok story & profile view blocked");

    // 3. Typing & online status blocked
    await page.win.fetch("https://www.tiktok.com/im/send_typing", {
        method: "POST",
        body: '{"conversation_id":"0:1:2"}',
    });
    await page.win.fetch("https://www.tiktok.com/im/online_status/report", {
        method: "POST",
        body: '{"online":true}',
    });
    assert.equal(page.fetchCalls.length, 0, "TikTok typing & online status blocked");

    // 4. Normal video feed request still passes
    await page.win.fetch("https://www.tiktok.com/api/recommend/item_list/?count=10", {
        method: "GET",
    });
    assert.equal(page.fetchCalls.length, 1, "TikTok feed request still passes");
});

test("Per-platform settings isolate Facebook, Instagram, and TikTok independently", async () => {
    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);

    // Enable Story block ONLY on TikTok, disable Seen ONLY on Instagram
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            platforms: {
                facebook: {
                    hideSeen: true,
                    blockStoryView: false,
                    blockTyping: false,
                    blockOnlineStatus: false,
                    focusGuard: true,
                    preserveLocalUnread: false,
                },
                instagram: {
                    hideSeen: false,
                    blockStoryView: false,
                    blockTyping: false,
                    blockOnlineStatus: false,
                },
                tiktok: {
                    hideSeen: true,
                    blockStoryView: true,
                    blockTyping: false,
                    blockOnlineStatus: false,
                },
            },
        },
    });

    const fbPage = createSimulatedPage({
        url: "https://www.facebook.com/stories/1/",
        chromeEnv,
        tabId: 61,
        frameId: 0,
    });
    const igPage = createSimulatedPage({
        url: "https://www.instagram.com/direct/t/1/",
        chromeEnv,
        tabId: 62,
        frameId: 0,
    });
    const ttPage = createSimulatedPage({
        url: "https://www.tiktok.com/messages",
        chromeEnv,
        tabId: 63,
        frameId: 0,
    });
    await sleep(40);

    // Facebook story view passes (disabled on FB)
    await fbPage.win.fetch("https://www.facebook.com/api/graphql/", {
        method: "POST",
        body: "fb_api_req_friendly_name=StoriesUpdateSeenStateMutation&variables=%7B%7D",
    });
    assert.equal(fbPage.fetchCalls.length, 1, "FB story view allowed when disabled on FB");

    // Instagram DM seen passes (disabled on IG)
    await igPage.win.fetch("https://www.instagram.com/api/v1/direct_v2/threads/1/items/2/seen/", {
        method: "POST",
        body: "action=mark_seen",
    });
    assert.equal(igPage.fetchCalls.length, 1, "IG DM seen allowed when disabled on IG");

    // TikTok story view blocked (enabled on TikTok)
    await ttPage.win.fetch("https://www.tiktok.com/tiktok/story/view/", {
        method: "POST",
        body: '{"item_id":"1"}',
    });
    assert.equal(ttPage.fetchCalls.length, 0, "TikTok story view blocked when enabled on TikTok");
});

test("TikTok Web protobuf POST /v3/conversation/mark_read is suppressed across fetch, Request, and XHR (homepage & /messages) while preserving sends, history, delivery acks, lookalikes, and Meta task 604", async () => {
    // Minimal realistic protobuf payload matching matrix-tiktok MarkConversationReadRequest:
    // field 1 (varint cmd=604: 0x08 0xdc 0x04), field 2 (sub_command=1: 0x10 0x01),
    // field 9 (client_platform="web"), plus non-UTF8 opaque bytes (0xff 0xfe).
    const protoMarkReadBytes = new Uint8Array([
        0x08, 0xdc, 0x04, 0x10, 0x01, 0x4a, 0x03, 0x77, 0x65, 0x62, 0xff, 0xfe, 0x80, 0x01,
    ]);
    const protoSendMsgBytes = new Uint8Array([
        0x08, 0x64, 0x12, 0x1b, ...Buffer.from("/v3/conversation/mark_read!"), 0xff, 0x80,
    ]);

    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);

    // 1. Homepage URL (where TikTok inbox panel opens with dm-new-conversation-item / dm-new-chatbox)
    const homePage = createSimulatedPage({
        url: "https://www.tiktok.com/",
        chromeEnv,
        tabId: 71,
        frameId: 0,
    });
    await sleep(30);

    const markReadUrl =
        "https://im-api-sg.tiktok.com/v3/conversation/mark_read?aid=1988&version_code=1.0.0&app_name=tiktok_web&device_platform=web_pc&msToken=tok";

    // Protection ON (default tiktok.hideSeen === true): fetch(url, init) with Uint8Array protobuf
    const resp1 = await homePage.win.fetch(markReadUrl, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-protobuf",
            Accept: "application/x-protobuf",
        },
        body: protoMarkReadBytes,
    });
    assert.equal(homePage.fetchCalls.length, 0, "protobuf POST /v3/conversation/mark_read blocked on homepage");
    assert.equal(resp1.status, 200);
    const buf1 = await resp1.arrayBuffer();
    assert.equal(buf1.byteLength, 0, "synthetic protobuf response returns empty ArrayBuffer(0)");

    // fetch(new Request(...)) with protobuf body
    if (typeof homePage.win.Request === "function") {
        const req = new homePage.win.Request(markReadUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-protobuf",
                Accept: "application/x-protobuf",
            },
            body: protoMarkReadBytes,
        });
        const respReq = await homePage.win.fetch(req);
        assert.equal(homePage.fetchCalls.length, 0, "Request-based protobuf mark_read blocked");
        assert.equal(respReq.status, 200);
    }

    // XHR with arraybuffer responseType and protobuf Content-Type
    const xhr = new homePage.win.XMLHttpRequest();
    xhr.responseType = "arraybuffer";
    let xhrLoaded = false;
    xhr.onload = () => {
        xhrLoaded = true;
    };
    xhr.open("POST", "https://im-api-va.tiktok.com/v3/conversation/mark_read?aid=1988");
    xhr.setRequestHeader?.("Content-Type", "application/x-protobuf");
    xhr.send(protoMarkReadBytes);
    await sleep(10);
    assert.equal(xhr.sentBodies.length, 0, "XHR protobuf /v3/conversation/mark_read blocked");
    assert.equal(xhr.status, 200);
    assert.ok(xhr.response instanceof ArrayBuffer || xhr.response?.byteLength === 0);
    assert.equal(xhrLoaded, true, "blocked XHR completes synthetically for caller");

    // Pass-through: message send (even containing '/v3/conversation/mark_read' text), history, delivery ack, and lookalikes
    await homePage.win.fetch("https://im-api-sg.tiktok.com/v1/message/send?aid=1988", {
        method: "POST",
        headers: { "Content-Type": "application/x-protobuf" },
        body: protoSendMsgBytes,
    });
    await homePage.win.fetch("https://im-api-sg.tiktok.com/v1/message/get_by_conversation?aid=1988", {
        method: "POST",
        headers: { "Content-Type": "application/x-protobuf" },
        body: protoMarkReadBytes,
    });
    await homePage.win.fetch("https://im-api-sg.tiktok.com/v1/message/delivery_ack?aid=1988", {
        method: "POST",
        headers: { "Content-Type": "application/x-protobuf" },
        body: protoMarkReadBytes,
    });
    // Lookalike method (GET), lookalike host, lookalike query param
    await homePage.win.fetch(markReadUrl, { method: "GET" });
    await homePage.win.fetch("https://not-tiktok.com/v3/conversation/mark_read", {
        method: "POST",
        body: protoMarkReadBytes,
    });
    await homePage.win.fetch(
        "https://www.tiktok.com/api/other?redirect=/v3/conversation/mark_read",
        { method: "POST", body: protoMarkReadBytes },
    );
    assert.equal(
        homePage.fetchCalls.length,
        6,
        "sends, history, delivery acks, GET, non-TikTok host, and query-param lookalikes all pass through",
    );

    // Protection OFF (tiktok.hideSeen === false) -> mark_read passes through
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            platforms: {
                facebook: { hideSeen: true, blockStoryView: false, blockTyping: false, blockOnlineStatus: false, focusGuard: true, preserveLocalUnread: false },
                instagram: { hideSeen: true, blockStoryView: false, blockTyping: false, blockOnlineStatus: false },
                tiktok: { hideSeen: false, blockStoryView: false, blockTyping: false, blockOnlineStatus: false },
            },
        },
    });
    await sleep(30);
    await homePage.win.fetch(markReadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-protobuf" },
        body: protoMarkReadBytes,
    });
    assert.equal(homePage.fetchCalls.length, 7, "mark_read passes when TikTok Hide Seen is OFF");

    // Verify Meta reaction task 604 (SendReactionV2) on Messenger is NOT affected by TikTok's 604
    const msgPage = createSimulatedPage({
        url: "https://www.messenger.com/t/555",
        chromeEnv,
        tabId: 72,
        frameId: 0,
    });
    await sleep(20);
    const ws = new msgPage.win.WebSocket("wss://edge-chat.messenger.com/chat");
    ws.send(
        JSON.stringify({
            tasks: [{ label: "604", payload: JSON.stringify({ thread_id: 555, reaction: "👍" }) }],
        }),
    );
    assert.equal(ws.sent.length, 1, "Meta SendReactionV2 (task 604) remains completely untouched");
});

// --- TikTok Frontier WebSocket mark-read (captured live 2026-12-11) ---------
// wss://im-ws-sg.tiktok.com/ws/v2 binary frame:
//   Frame{1 seqid, 2 logid, 3 service=5, 4 method=1, 5 headers*, 7 "pb", 8 payload}
//   payload = Request{1 cmd, 2 seq, 3 "1.8.5", 8 body}, body = {604: MarkConversationRead{...}}
function pbVarint(n) {
    const out = [];
    let v = BigInt(n);
    do {
        let b = Number(v & 0x7fn);
        v >>= 7n;
        if (v > 0n) b |= 0x80;
        out.push(b);
    } while (v > 0n);
    return out;
}
const pbInt = (field, n) => [...pbVarint(field * 8), ...pbVarint(n)];
const pbBytes = (field, bytes) => [...pbVarint(field * 8 + 2), ...pbVarint(bytes.length), ...bytes];
const pbStr = (field, s) => pbBytes(field, [...Buffer.from(s)]);

function tiktokFrontierFrame({ cmd, bodyField, payloadType = "pb" }) {
    const inner = [
        ...pbStr(1, "0:1:1111111111111111111:2222222222222222222"),
        ...pbInt(2, 7479476103766212880n),
        ...pbInt(3, 1),
        ...pbInt(4, 1797003392968494n),
        ...pbInt(11, 757),
    ];
    const request = [
        ...pbInt(1, cmd),
        ...pbInt(2, 10020),
        ...pbStr(3, "1.8.5"),
        ...pbStr(4, ""),
        ...pbInt(5, 3),
        ...pbBytes(8, pbBytes(bodyField, inner)),
        ...pbStr(9, "device"),
        ...pbStr(11, "web"),
    ];
    return new Uint8Array([
        ...pbInt(1, 10020),
        ...pbInt(2, 1797003415913n),
        ...pbInt(3, 5),
        ...pbInt(4, 1),
        ...pbBytes(5, [...pbStr(1, "aid"), ...pbStr(2, "1988")]),
        ...pbStr(7, payloadType),
        ...pbBytes(8, request),
    ]);
}

test("TikTok Web Frontier WebSocket mark-read frame (cmd 2002, body field 604) is dropped only on TikTok sockets with Hide Seen ON", async () => {
    const markRead = tiktokFrontierFrame({ cmd: 2002, bodyField: 604 });
    const history = tiktokFrontierFrame({ cmd: 301, bodyField: 301 });
    const sendMsg = tiktokFrontierFrame({ cmd: 100, bodyField: 100 });
    const jsonTyped = tiktokFrontierFrame({ cmd: 2002, bodyField: 604, payloadType: "json" });

    const chromeEnv = createFakeChromeEnv();
    const { chrome: popupChrome } = bootBackgroundInVm(chromeEnv);
    const page = createSimulatedPage({
        url: "https://www.tiktok.com/messages",
        chromeEnv,
        tabId: 81,
        frameId: 0,
    });
    await sleep(30);

    const ws = new page.win.WebSocket("wss://im-ws-sg.tiktok.com/ws/v2?aid=1988");

    // Protection ON (default): mark-read dropped as Uint8Array and as ArrayBuffer
    ws.send(markRead);
    ws.send(markRead.buffer.slice(0));
    assert.equal(ws.sent.length, 0, "Frontier mark-read frame dropped");

    // Pass-through: history, message send, non-"pb" payload, heartbeat text, truncated bytes
    ws.send(history);
    ws.send(sendMsg);
    ws.send(jsonTyped);
    ws.send("hi");
    ws.send(markRead.slice(0, 40));
    assert.equal(ws.sent.length, 5, "history, sends, other payload types, pings and junk pass");

    // Same bytes on a Messenger socket are never touched (604 is Meta SendReactionV2 there)
    const msgPage = createSimulatedPage({
        url: "https://www.messenger.com/t/555",
        chromeEnv,
        tabId: 82,
        frameId: 0,
    });
    await sleep(20);
    const metaWs = new msgPage.win.WebSocket("wss://edge-chat.messenger.com/chat");
    metaWs.send(markRead);
    assert.equal(metaWs.sent.length, 1, "TikTok frame shape is not matched on Meta sockets");

    // Protection OFF -> mark-read passes
    await popupChrome.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: {
            platforms: {
                facebook: { hideSeen: true, blockStoryView: false, blockTyping: false, blockOnlineStatus: false, focusGuard: true, preserveLocalUnread: false },
                instagram: { hideSeen: true, blockStoryView: false, blockTyping: false, blockOnlineStatus: false },
                tiktok: { hideSeen: false, blockStoryView: false, blockTyping: false, blockOnlineStatus: false },
            },
        },
    });
    await sleep(30);
    ws.send(markRead);
    assert.equal(ws.sent.length, 6, "mark-read frame passes when TikTok Hide Seen is OFF");
});
