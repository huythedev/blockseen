import assert from "node:assert/strict";
import test from "node:test";
import { createSimulatedPage, FakeEvent, FakeEventTarget } from "./helpers/vm-harness.js";

test("Focus interception spoofs document.hasFocus independently, keeps visibilityState visible, and preserves composer element focus events", () => {
    const page = createSimulatedPage({
        url: "https://www.messenger.com/t/12345",
    });

    // 1. Default: hideSeen=true, focusGuard=true -> hasFocus() is false, visibilityState stays visible!
    assert.equal(page.doc.hasFocus(), false);
    assert.equal(page.doc.visibilityState, "visible");
    assert.equal(page.doc.hidden, false);

    // 2. Window/document focus events suppressed, while composer textbox element focusin fires!
    let winFocusCount = 0;
    let docFocusInCount = 0;
    let composerFocusInCount = 0;

    const onWinFocus = () => {
        winFocusCount += 1;
    };
    page.win.addEventListener("focus", onWinFocus);
    page.doc.addEventListener("focusin", (evt) => {
        if (evt.target === page.doc) docFocusInCount += 1;
        else composerFocusInCount += 1;
    });

    page.win.dispatchEvent(new FakeEvent("focus", { target: page.win }));
    page.doc.dispatchEvent(new FakeEvent("focusin", { target: page.doc }));
    assert.equal(winFocusCount, 0, "window focus event suppressed while protected");
    assert.equal(docFocusInCount, 0, "document-target focusin suppressed");

    // Simulate user clicking into Lexical/DraftJS composer textbox
    const composerTextbox = new FakeEventTarget();
    page.doc.dispatchEvent(
        new FakeEvent("focusin", { target: composerTextbox, bubbles: true }),
    );
    assert.equal(
        composerFocusInCount,
        1,
        "element-target focusin on composer textbox MUST pass for keyboard input",
    );

    // 3. Independently toggling `focusGuard: false` (while `hideSeen` stays true) restores native focus!
    page.updateSettings({ hideSeen: true, focusGuard: false });
    assert.equal(page.doc.hasFocus(), true);
    page.win.dispatchEvent(new FakeEvent("focus", { target: page.win }));
    assert.equal(winFocusCount, 1);

    // 4. `removeEventListener` unwraps cleanly
    page.win.removeEventListener("focus", onWinFocus);
    page.win.dispatchEvent(new FakeEvent("focus", { target: page.win }));
    assert.equal(winFocusCount, 1, "removed focus listener does not fire");
});

test("Focus interception preserves native focus on Message Requests, Facebook Watch/video pages, and Facebook feed startup grace", () => {
    // 1. Messenger Message Requests route
    const reqPage = createSimulatedPage({
        url: "https://www.messenger.com/requests/t/999",
    });
    assert.equal(reqPage.doc.hasFocus(), true);

    // 2. Facebook Watch / video non-messaging route
    const watchPage = createSimulatedPage({
        url: "https://www.facebook.com/watch/?v=12345",
    });
    assert.equal(watchPage.doc.hasFocus(), true);

    // 3. Facebook feed startup keeps 15s grace, then switches to passive-unfocused
    const feedPage = createSimulatedPage({
        url: "https://www.facebook.com/",
    });
    assert.equal(feedPage.doc.hasFocus(), true, "initial 15s startup grace keeps native focus");
    feedPage.advanceClock(16_000);
    assert.equal(feedPage.doc.hasFocus(), false, "after startup grace, passive unfocused engages");

    // Passive unfocused on Facebook feed still delivers focus events so mini-chat loaders work
    let feedFocusEvents = 0;
    feedPage.win.addEventListener("focus", () => {
        feedFocusEvents += 1;
    });
    feedPage.win.dispatchEvent(new FakeEvent("focus", { target: feedPage.win }));
    assert.equal(feedFocusEvents, 1, "passive-unfocused delivers focus events for loaders");

    // 4. MAW proxy frame uses passive-unfocused
    const mawProxy = createSimulatedPage({
        url: "https://www.fbsbx.com/maw_proxy_page/?__cci=abc",
    });
    assert.equal(mawProxy.doc.hasFocus(), false);
    assert.equal(mawProxy.doc.visibilityState, "visible");

    // 5. Clicking a "Message Requests" link on Messenger grants 15s hydration grace
    const navPage = createSimulatedPage({
        url: "https://www.messenger.com/t/100",
    });
    assert.equal(navPage.doc.hasFocus(), false);
    const requestLink = {
        getAttribute(name) {
            return name === "href" ? "/requests" : "Message requests";
        },
        closest() {
            return this;
        },
    };
    navPage.doc.dispatchEvent(
        new FakeEvent("pointerdown", { target: requestLink }),
    );
    assert.equal(navPage.doc.hasFocus(), true, "click-to-requests activates native focus grace");
    navPage.advanceClock(16_000);
    assert.equal(navPage.doc.hasFocus(), false, "grace expires cleanly back to unfocused");
});
