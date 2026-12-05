// Copies non-TypeScript renderer assets (HTML/CSS) into dist.
const fs = require("fs");
const path = require("path");

const src = path.join(__dirname, "..", "src", "renderer");
const out = path.join(__dirname, "..", "dist", "web", "renderer");
fs.mkdirSync(out, { recursive: true });
for (const name of fs.readdirSync(src)) {
  if (/\.(html|css|svg|png)$/i.test(name)) {
    fs.copyFileSync(path.join(src, name), path.join(out, name));
  }
}
fs.copyFileSync(
  path.join(__dirname, "..", "node_modules", "lucide", "dist", "umd", "lucide.min.js"),
  path.join(out, "lucide.js"),
);
