const fs = require("fs");

const filePath = "docs/Master Type.md";
const outPath = "Master-type.json";

const content = fs.readFileSync(filePath, "utf8");

function parseMarkdownTable(text) {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("|"));
  if (lines.length < 3) return null;

  // Header row
  const headerCells = lines[0].split("|").slice(1, -1).map((c) => c.trim());
  // Separator row (lines[1]) - skip
  // Data rows
  const rows = [];
  for (let i = 2; i < lines.length; i++) {
    const cells = lines[i].split("|").slice(1, -1).map((c) => c.trim());
    const obj = {};
    headerCells.forEach((h, idx) => {
      obj[h] = cells[idx] === undefined ? "" : cells[idx];
    });
    rows.push(obj);
  }
  return { headers: headerCells, rows };
}

// Split content into sections by markdown headings
const sections = content.split(/^## (.+)$/m);
const result = {};

let currentSection = null;
// sections: [before, title1, body1, title2, body2, ...]
for (let i = 1; i < sections.length; i += 2) {
  const title = sections[i].trim();
  const body = sections[i + 1] || "";
  const table = parseMarkdownTable(body);
  if (table) {
    result[title] = {
      headers: table.headers,
      count: table.rows.length,
      data: table.rows,
    };
  } else {
    result[title] = {
      headers: [],
      count: 0,
      data: [],
    };
  }
}

// Save JSON
fs.writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");

console.log("Done. Output: " + outPath);
console.log("Sections:", Object.keys(result));
for (const [k, v] of Object.entries(result)) {
  console.log(`  - ${k}: ${v.count} rows`);
}
