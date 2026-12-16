import assert from "node:assert/strict";
import test from "node:test";
import {
  checkPrivacyPatterns,
  loadPrivacyDenylist,
  resolveDenylistPath,
} from "./lib/resume-inputs.mjs";

test("checkPrivacyPatterns catches +91 with or without separators (synthetic numbers)", () => {
  for (const sample of [
    "Contact +910000000000 for details",
    "Phone: +91 00000 00000",
    "Mobile +91-0000000000",
    "Call 9000000000 anytime",
    "Call 90000 00000 anytime",
    "href=tel:0000000000",
  ]) {
    const issues = checkPrivacyPatterns(sample, "synthetic-phone");
    assert.ok(
      issues.length > 0,
      `Expected phone guard to flag synthetic sample: ${sample}`,
    );
  }
});

test("checkPrivacyPatterns catches PIN codes, middle dots, month dates, em dashes, and banned phrases", () => {
  for (const sample of [
    "Hyderabad 500000",
    "Hyderabad · India",
    "Mar 2026 – Present",
    "ASBL — Software Engineer",
    "Open to remote roles",
    "Hybrid roles preferred",
    "Notice period 30 days",
    "Expected CTC",
  ]) {
    const issues = checkPrivacyPatterns(sample, "synthetic-pattern");
    assert.ok(issues.length > 0, `Expected pattern guard to flag: ${sample}`);
  }
});

test("checkPrivacyPatterns allows clean resume copy and PDF list bullets when opted in", () => {
  const clean =
    "Senior frontend engineer with 8 years across B2B SaaS, fintech, and real estate. " +
    "2026 – Present, Hyderabad, India. PWA for hybrid learning platforms. 100–200 to 1–2.";
  assert.deepEqual(checkPrivacyPatterns(clean, "clean"), []);

  const withBullet = "• Built a Vue PWA used by 15k+ shop owners.";
  assert.ok(checkPrivacyPatterns(withBullet, "html").length > 0);
  assert.deepEqual(
    checkPrivacyPatterns(withBullet, "pdf", { allowListBullets: true }),
    [],
  );
});

test("denylist path comes only from RESUME_PRIVACY_DENYLIST and skips cleanly when unset", async () => {
  const prev = process.env.RESUME_PRIVACY_DENYLIST;
  try {
    delete process.env.RESUME_PRIVACY_DENYLIST;
    assert.equal(resolveDenylistPath(), null);
    const result = await loadPrivacyDenylist();
    assert.equal(result.status, "unset");
    assert.equal(result.path, null);
    assert.deepEqual(result.entries, []);
  } finally {
    if (prev !== undefined) {
      process.env.RESUME_PRIVACY_DENYLIST = prev;
    }
  }
});
