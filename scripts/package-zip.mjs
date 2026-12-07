/**
 * Packages `dist/` into a loadable Chrome extension ZIP archive (with
 * `manifest.json` at the root of the archive) plus a `.sha256` checksum file.
 */

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUILD_VERIFICATION, EXTENSION_VERSION } from "../src/shared/constants.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST_DIR = path.join(ROOT, "dist");
const RELEASES_DIR = path.join(ROOT, "releases");

function createPackageZip() {
    fs.mkdirSync(RELEASES_DIR, { recursive: true });
    const statusSlug = BUILD_VERIFICATION.verified ? "verified" : "unverified";
    const zipName = `blockseen-v${EXTENSION_VERSION}-${statusSlug}.zip`;
    const zipPath = path.join(RELEASES_DIR, zipName);
    const shaPath = `${zipPath}.sha256`;

    fs.rmSync(zipPath, { force: true });
    fs.rmSync(shaPath, { force: true });

    execFileSync("zip", ["-r", "-q", "-X", zipPath, "."], {
        cwd: DIST_DIR,
        stdio: "inherit",
    });

    const bytes = fs.readFileSync(zipPath);
    const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
    fs.writeFileSync(shaPath, `${sha256}  ${zipName}\n`, "utf8");

    console.log(`Created ${zipPath}`);
    console.log(`SHA-256: ${sha256}`);
}

createPackageZip();
