import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { findResumeGuardViolations } from "../src/utils/resume-guard.ts";

test("resume guard catches +91 with or without separators and other synthetic phone/PIN/format patterns", () => {
  for (const sample of [
    "Contact +910000000000 for details",
    "Phone: +91 00000 00000",
    "Mobile +91-0000000000",
    "Call 9000000000 anytime",
    "Call 90000 00000 anytime",
    "href=tel:0000000000",
    "Hyderabad 500000",
    "Hyderabad · India",
    "• bullet glyph",
    "Mar 2026 – Present",
    "ASBL — Software Engineer",
    "Open to remote roles",
    "Hybrid roles preferred",
    "Notice period 30 days",
    "Expected CTC",
  ]) {
    assert.ok(
      findResumeGuardViolations(sample).length > 0,
      `Expected resume guard to flag synthetic sample: ${sample}`,
    );
  }
});

test("resume guard allows clean resume copy", () => {
  const clean =
    "Senior frontend engineer with 8 years across B2B SaaS, fintech, and real estate. " +
    "2026 – Present, Hyderabad, India. PWA for hybrid learning platforms. 100–200 to 1–2.";
  assert.deepEqual(findResumeGuardViolations(clean), []);
});

test("resume-check warns when RESUME_PRIVACY_DENYLIST is unset and fails non-zero when set to a missing temp path", () => {
  const missingPath = join(
    tmpdir(),
    `botfolio-missing-denylist-${process.pid}-${Date.now()}.txt`,
  );
  let failed = false;
  let stderr = "";
  try {
    execFileSync(process.execPath, ["scripts/resume-check.mjs"], {
      encoding: "utf8",
      stdio: "pipe",
      env: { ...process.env, RESUME_PRIVACY_DENYLIST: missingPath },
    });
  } catch (error) {
    failed = true;
    stderr = String(error.stderr ?? "");
  }
  assert.equal(failed, true, "resume-check.mjs must exit non-zero on missing denylist");
  assert.match(
    stderr,
    /RESUME_PRIVACY_DENYLIST is set, but the file is missing or unreadable/,
  );
});

test("resume-check scans raw resume.md including YAML comments for guard and denylist matches", () => {
  const dir = mkdtempSync(join(tmpdir(), "botfolio-raw-resume-test-"));
  try {
    const tempResume = join(dir, "resume.md");
    const tempDenylist = join(dir, "denylist.txt");
    writeFileSync(
      tempResume,
      "---\nname: Synthetic User\n# +910000000000\n# SYNTHETIC-COMMENT-TOKEN-999\n---\nSummary text.\n",
      "utf8",
    );
    writeFileSync(tempDenylist, "SYNTHETIC-COMMENT-TOKEN-999\n", "utf8");

    let failed = false;
    let stderr = "";
    try {
      execFileSync(process.execPath, ["scripts/resume-check.mjs"], {
        encoding: "utf8",
        stdio: "pipe",
        env: {
          ...process.env,
          RESUME_SOURCE_PATH: tempResume,
          RESUME_PRIVACY_DENYLIST: tempDenylist,
        },
      });
    } catch (error) {
      failed = true;
      stderr = String(error.stderr ?? "");
    }

    assert.equal(failed, true, "resume-check.mjs must fail on disallowed YAML comment");
    assert.match(stderr, /raw-file guard violation \(\+91 country code\)/);
    assert.match(
      stderr,
      /src\/content\/resume\/resume\.md: matched privacy denylist entry #1 \(value redacted\)/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
