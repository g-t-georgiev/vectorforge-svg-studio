/** A CRLF file in a real window: canvas and code edits change only what they touch. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { click, press, typeText } from "./cdp.ts";
import { MOD, type Scenario, sleep } from "./harness.ts";
import { codeText, drag, pointIn, studioShowing } from "./studio.ts";

const LINES = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`,
  `  <rect id="plate" x="10" y="10" width="80" height="80" fill="#cbd5e1"/>`,
  `  <circle id="crlf-dot" cx="50" cy="50" r="15" fill="#2563eb"/>`,
  `</svg>`,
];

const scenario: Scenario = {
  name: "line-endings",
  files: { "crlf.svg": `${LINES.join("\r\n")}\r\n` },
  async run({ vs, full, workspace, check, screenshot }) {
    if (!full) return;
    await vs.quickOpen("crlf.svg");
    await sleep(3000);
    await vs.command("SVG Studio: Open Split Preview");
    const studio = await studioShowing(vs, "crlf-dot");
    await sleep(1000);

    const from = await pointIn(studio, "circle");
    await drag(vs.page, from, { x: from.x + 40, y: from.y + 20 });
    await sleep(900);
    await click(vs.page, await pointIn(studio, ".cm-content .cm-line:last-child"));
    await press(vs.page, "End", [MOD]);
    await typeText(vs.page, "<!--a-->");
    await press(vs.page, "Enter");
    await typeText(vs.page, "<!--b-->");
    await sleep(900);
    await press(vs.page, "s", [MOD]);
    await sleep(1200);

    const saved = readFileSync(join(workspace, "crlf.svg"), "utf8");
    const lines = saved.split("\r\n");
    check(
      "CRLF file: the drag edits the circle and nothing else",
      !saved.includes('cx="50"') && [0, 1, 3].every((i) => lines[i] === LINES[i]),
      lines[2],
    );
    check(
      "CRLF file: typing lands at the end, Enter writes CRLF",
      /<\/svg>\r\n<!--a-->\r\n\s*<!--b-->$/.test(saved),
      JSON.stringify(saved.slice(-40)),
    );
    check("CRLF file: no bare LF line breaks", !saved.replace(/\r\n/g, "").includes("\n"));
    check(
      "CRLF file: the studio shows what was saved",
      (await codeText(studio)) === saved.replace(/\r\n/g, "\n"),
    );
    await screenshot("saved");
  },
};

export default scenario;
