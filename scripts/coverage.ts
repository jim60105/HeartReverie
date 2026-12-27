// Copyright (C) 2026 Jim Chen <Jim@ChenJ.im>, licensed under AGPL-3.0-or-later
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU AFFERO GENERAL PUBLIC LICENSE as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
// GNU AFFERO GENERAL PUBLIC LICENSE for more details.
//
// You should have received a copy of the GNU AFFERO GENERAL PUBLIC LICENSE
// along with this program. If not, see <https://www.gnu.org/licenses/>.

import fs from "node:fs/promises";
import process from "node:process";

interface CoverageTotals {
  totalLines: number;
  coveredLines: number;
}

function normalizeLcov(content: string): string {
  return content.endsWith("\n") ? content : `${content}\n`;
}

function parseLcov(content: string): CoverageTotals {
  let totalLines = 0;
  let coveredLines = 0;

  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("DA:")) {
      continue;
    }

    const [, hitsRaw] = line.slice(3).split(",");
    const hits = Number.parseInt(hitsRaw ?? "0", 10);
    totalLines += 1;
    if (Number.isFinite(hits) && hits > 0) {
      coveredLines += 1;
    }
  }

  return { totalLines, coveredLines };
}

function printUsage(): never {
  console.error(
    "Usage:\n" +
      "  scripts/coverage.ts merge <backend-lcov> <frontend-lcov> <output>\n" +
      "  scripts/coverage.ts summary <lcov>\n" +
      "  scripts/coverage.ts gate <lcov> <threshold>",
  );
  process.exit(2);
}

function getLineCoveragePercent(content: string): number {
  const totals = parseLcov(content);
  if (totals.totalLines === 0) {
    console.error("No DA entries found in LCOV report.");
    process.exit(1);
  }
  return (totals.coveredLines / totals.totalLines) * 100;
}

const [command, ...args] = process.argv.slice(2);
if (command === "merge") {
  if (args.length !== 3) {
    printUsage();
  }
  const [backendPath, frontendPath, outputPath] = args as [string, string, string];
  const [backendLcov, frontendLcov] = await Promise.all([
    fs.readFile(backendPath, "utf8"),
    fs.readFile(frontendPath, "utf8"),
  ]);
  await fs.writeFile(
    outputPath,
    `${normalizeLcov(backendLcov)}${normalizeLcov(frontendLcov)}`,
  );
  console.log(`Merged LCOV report written to ${outputPath}`);
  process.exit(0);
}

if (command === "summary") {
  if (args.length !== 1) {
    printUsage();
  }
  const [lcovPath] = args as [string];
  const lcov = await fs.readFile(lcovPath, "utf8");
  const percent = getLineCoveragePercent(lcov);
  console.log(`Combined line coverage: ${percent.toFixed(2)}%`);
  process.exit(0);
}

if (command === "gate") {
  if (args.length !== 2) {
    printUsage();
  }
  const [lcovPath, thresholdRaw] = args as [string, string];
  const threshold = Number.parseFloat(thresholdRaw);
  if (!Number.isFinite(threshold)) {
    console.error(`Invalid threshold: ${thresholdRaw}`);
    process.exit(2);
  }
  const lcov = await fs.readFile(lcovPath, "utf8");
  const percent = getLineCoveragePercent(lcov);
  console.log(
    `Combined line coverage: ${percent.toFixed(2)}% (threshold: > ${threshold.toFixed(2)}%)`,
  );
  if (percent <= threshold) {
    console.error("Coverage gate failed.");
    process.exit(1);
  }
  console.log("Coverage gate passed.");
  process.exit(0);
}

printUsage();
