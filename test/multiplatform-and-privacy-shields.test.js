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
