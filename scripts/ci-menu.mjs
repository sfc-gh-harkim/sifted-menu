#!/usr/bin/env node
// CI entry point: scrape via API on every run, fall back to the last good menu
// (deployed site or the copy committed in the repo) instead of deploying an
// empty scrape result, and tell the workflow whether to deploy / commit.

import { readFile, appendFile } from "node:fs/promises";
import {
  writeMenu,
  scrapeMenu,
  isValidMenu,
  weekLabelForDate,
  targetWeekRef,
} from "./scrape.mjs";

const PAGES_MENU_URL =
  process.env.PAGES_MENU_URL ??
  "https://sfc-gh-harkim.github.io/sifted-menu/data/menu.json";
const COMMITTED_MENU_PATH = new URL("../data/menu.json", import.meta.url);
const EVENT_NAME = process.env.GITHUB_EVENT_NAME ?? "manual";

async function fetchDeployedMenu() {
  const res = await fetch(`${PAGES_MENU_URL}?t=${Date.now()}`, {
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; sifted-menu-ci/1.0)",
      accept: "application/json",
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Could not load deployed menu (${res.status})`);
  }
  return res.json();
}

async function readCommittedMenu() {
  return JSON.parse(await readFile(COMMITTED_MENU_PATH, "utf8"));
}

async function tryLoad(label, loader) {
  try {
    const menu = await loader();
    return isValidMenu(menu) ? menu : null;
  } catch (err) {
    console.warn(`No ${label} menu available: ${err.message}`);
    return null;
  }
}

function describeMenu(menu) {
  return `${menu.weekLabel} (${menu.days.length} days, generated ${menu.generatedAt})`;
}

function contentKey(menu) {
  if (!menu) return null;
  const { generatedAt: _ignored, ...rest } = menu;
  return JSON.stringify(rest);
}

function sameContent(a, b) {
  return contentKey(a) === contentKey(b);
}

// Sifted occasionally drops days mid-week (or a single day's fetch fails).
// Keep those days from the last good same-week menu rather than losing them.
function fillMissingDays(scraped, previous) {
  const have = new Set(scraped.days.map((d) => d.date));
  const missing = previous.days.filter((d) => !have.has(d.date));
  if (missing.length === 0) return scraped;
  console.log(
    `Keeping ${missing.length} day(s) from previous menu: ${missing.map((d) => d.day).join(", ")}`,
  );
  const days = [...scraped.days, ...missing].sort(
    (a, b) => new Date(a.date) - new Date(b.date),
  );
  return { ...scraped, days };
}

function newest(menus) {
  return [...menus].sort(
    (a, b) => new Date(b.generatedAt) - new Date(a.generatedAt),
  )[0];
}

function annotate(level, message) {
  if (process.env.GITHUB_ACTIONS) console.log(`::${level}::${message}`);
  else console.warn(message);
}

async function setOutputs(outputs) {
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${v}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
  }
}

async function summarize(text) {
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, text + "\n");
  }
}

async function main() {
  const ref = targetWeekRef(new Date());
  const targetLabel = weekLabelForDate(ref);
  console.log(`Target: ${targetLabel} (event: ${EVENT_NAME})`);

  const [deployed, committed] = await Promise.all([
    tryLoad("deployed", fetchDeployedMenu),
    tryLoad("committed", readCommittedMenu),
  ]);
  const known = [deployed, committed].filter(Boolean);
  const sameWeek = known.filter((m) => m.weekLabel === targetLabel);

  let scraped = null;
  try {
    scraped = await scrapeMenu(ref);
  } catch (err) {
    console.error(`Scrape failed: ${err.message}`);
  }

  let menu;
  if (isValidMenu(scraped)) {
    menu = sameWeek.length ? fillMissingDays(scraped, newest(sameWeek)) : scraped;
    console.log(`Scraped fresh menu: ${describeMenu(menu)}`);
  } else if (known.length) {
    menu = sameWeek.length ? newest(sameWeek) : newest(known);
    if (menu.weekLabel === targetLabel) {
      console.log(`Scrape returned no usable menu; keeping ${describeMenu(menu)}`);
    } else {
      // Expected early Monday before Sifted publishes; later slots retry.
      annotate(
        "warning",
        `${targetLabel} is not published yet (or scrape failed); still serving ${describeMenu(menu)}.`,
      );
    }
  } else {
    throw new Error(
      "No valid menu available to deploy (scrape empty and no previous menu).",
    );
  }

  await writeMenu(menu);

  const deploy =
    EVENT_NAME !== "schedule" || !deployed || !sameContent(menu, deployed);
  const commit = !committed || !sameContent(menu, committed);
  await setOutputs({
    deploy,
    commit,
    week: menu.weekLabel,
    fresh: menu.weekLabel === targetLabel,
  });
  await summarize(
    `**Menu:** ${describeMenu(menu)}\n\n` +
      `Target week: ${targetLabel} · deploy: ${deploy} · commit: ${commit}`,
  );
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
