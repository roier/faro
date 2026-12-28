import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatBudgetGateReport, runBudgetGate } from "../dist/budget.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jsonMode = process.argv.includes("--json");

const report = await runBudgetGate({ rootDir });

if (process.env.GITHUB_STEP_SUMMARY) {
  const md = formatBudgetGateReport(report, { markdown: true });
  await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, "utf8");
}

if (jsonMode) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${formatBudgetGateReport(report)}\n`);
}

if (!report.ok) {
  process.exitCode = 1;
}
