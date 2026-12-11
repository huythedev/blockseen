/**
 * Validates the unpacked `dist/` extension package for Manifest V3 compliance,
 * minimal permissions, host scoping, privacy invariants, and honest build
 * verification labelling.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILD_VERIFICATION, EXTENSION_VERSION } from "../src/shared/constants.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, "dist");

const EXPECTED_PERMISSIONS = ["storage"];
const EXPECTED_HOST_PERMISSIONS = [
    "https://*.messenger.com/*",
    "https://www.facebook.com/*",
    "https://web.facebook.com/*",
    "https://www.fbsbx.com/*",
    "https://*.instagram.com/*",
    "https://*.tiktok.com/*",
];
const EXPECTED_CONTENT_MATCHES = [
    "https://*.messenger.com/*",
    "https://www.facebook.com/*",
    "https://web.facebook.com/*",
    "https://www.fbsbx.com/*",
    "https://*.instagram.com/*",
    "https://*.tiktok.com/*",
];

function collectDistFiles(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...collectDistFiles(full));
        else out.push(full);
    }
    return out;
}

export function validatePackage() {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const manifest = JSON.parse(
        fs.readFileSync(path.join(DIST_DIR, "manifest.json"), "utf8"),
    );

    assert.equal(manifest.manifest_version, 3, "manifest_version must be 3");
    assert.equal(manifest.minimum_chrome_version, "119", "minimum_chrome_version must be 119");
    assert.ok(manifest.name.length <= 75, "manifest name must be <= 75 chars for CWS");
    assert.ok(manifest.description.length <= 132, "manifest description must be <= 132 chars for CWS");
    assert.equal(manifest.version, pkg.version, "manifest version must match package.json");
    assert.equal(manifest.version, EXTENSION_VERSION, "manifest version must match EXTENSION_VERSION");

    assert.deepEqual(
        manifest.permissions,
        EXPECTED_PERMISSIONS,
        "manifest permissions must contain only ['storage']",
    );
    assert.deepEqual(
        manifest.host_permissions,
        EXPECTED_HOST_PERMISSIONS,
        "manifest host_permissions must match implemented Messenger/Facebook/MAW surfaces only",
    );

    // Ensure both ISOLATED and MAIN document_start scripts exist and match exact hosts
    assert.equal(manifest.content_scripts.length, 2, "must have ISOLATED and MAIN content scripts");
    const worlds = manifest.content_scripts.map((cs) => cs.world).sort();
    assert.deepEqual(worlds, ["ISOLATED", "MAIN"]);

    for (const cs of manifest.content_scripts) {
        assert.equal(cs.run_at, "document_start", "content scripts must run at document_start");
        assert.equal(cs.all_frames, true, "content scripts must cover MAW proxy subframes");
        assert.equal(cs.match_origin_as_fallback, true);
        // Chrome refuses to load the whole extension if a pattern has a path other than "/*" while match_origin_as_fallback is on.
        for (const pattern of cs.matches) {
            assert.ok(pattern.endsWith("/*"), `match_origin_as_fallback requires path "/*": ${pattern}`);
        }
        assert.deepEqual(cs.matches, EXPECTED_CONTENT_MATCHES);
        for (const jsRel of cs.js) {
            assert.ok(
                fs.existsSync(path.join(DIST_DIR, jsRel)),
                `missing content script asset: ${jsRel}`,
            );
        }
    }

    assert.ok(
        fs.existsSync(path.join(DIST_DIR, manifest.background.service_worker)),
        "missing background service worker",
    );
    assert.ok(
        fs.existsSync(path.join(DIST_DIR, manifest.action.default_popup)),
        "missing popup HTML",
    );

    for (const iconRel of Object.values(manifest.icons)) {
        assert.ok(
            fs.existsSync(path.join(DIST_DIR, iconRel)),
            `missing icon asset: ${iconRel}`,
        );
    }

    // Scan emitted JS/HTML/CSS for forbidden remote scripts, analytics, cookie access, or eval
    const jsAndHtmlFiles = collectDistFiles(DIST_DIR).filter((f) =>
        /\.(?:js|html|css|json)$/i.test(f),
    );
    for (const file of jsAndHtmlFiles) {
        const text = fs.readFileSync(file, "utf8");
        const rel = path.relative(DIST_DIR, file);
        assert.ok(!/\beval\s*\(/.test(text), `forbidden eval() in ${rel}`);
        assert.ok(!/\bnew\s+Function\s*\(/.test(text), `forbidden new Function() in ${rel}`);
        assert.ok(!/document\.cookie/.test(text), `forbidden document.cookie access in ${rel}`);
        assert.ok(!/chrome\.cookies/.test(text), `forbidden chrome.cookies access in ${rel}`);
        if (rel !== "manifest.json") {
            assert.ok(
                !/https?:\/\/(?!www\.w3\.org)/i.test(text),
                `unexpected external URL literal in ${rel}`,
            );
        }
    }

    // Honest build verification consistency check
    if (!BUILD_VERIFICATION.verified) {
        assert.equal(BUILD_VERIFICATION.status, "UNVERIFIED");
        assert.deepEqual(BUILD_VERIFICATION.verifiedSurfaces, []);
    } else {
        assert.ok(
            Array.isArray(BUILD_VERIFICATION.verifiedSurfaces) &&
                BUILD_VERIFICATION.verifiedSurfaces.length > 0,
            "verified builds must list exact verifiedSurfaces",
        );
        assert.ok(
            Boolean(BUILD_VERIFICATION.verifiedAt),
            "verified builds must record verifiedAt date",
        );
    }

    console.log("Package validation passed: MV3 manifest, permissions, assets, and privacy invariants OK.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    validatePackage();
}
