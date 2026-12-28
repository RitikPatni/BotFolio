#!/usr/bin/env node
/**
 * Strictly validate an untrusted library-snapshot.json file before refresh.
 *
 * Usage:
 *   node scripts/library-validate.mjs --input <snapshot.json> [--existing <src/data/library.json>]
 */

import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import process from "node:process";
import { MAX_SNAPSHOT_BYTES, validateSnapshotBytes } from "./lib/library-snapshot.mjs";

async function main() {
  const args = process.argv.slice(2);
  const inputIdx = args.indexOf("--input");
  const existingIdx = args.indexOf("--existing");
  const inputPath = inputIdx !== -1 ? args[inputIdx + 1] : null;
  const existingPath = existingIdx !== -1 ? args[existingIdx + 1] : null;

  if (!inputPath) {
    console.error("Usage: node scripts/library-validate.mjs --input <snapshot.json> [--existing <library.json>]");
    process.exit(1);
  }

  const fileStat = await stat(inputPath);
  if (fileStat.size > MAX_SNAPSHOT_BYTES) {
    throw new Error(`Snapshot file exceeds max size (${fileStat.size} > ${MAX_SNAPSHOT_BYTES} bytes)`);
  }

  let existingFinishedCount = null;
  if (existingPath && existsSync(existingPath)) {
    const existing = JSON.parse(await readFile(existingPath, "utf8"));
    if (Array.isArray(existing.books)) {
      existingFinishedCount = existing.books.length;
    }
  }

  const raw = await readFile(inputPath);
  const result = validateSnapshotBytes(raw, { existingFinishedCount });

  console.log(
    JSON.stringify({
      ok: true,
      finishedCount: result.finishedCount,
      currentlyReadingCount: result.currentlyReadingCount,
      existingFinishedCount,
    }),
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
