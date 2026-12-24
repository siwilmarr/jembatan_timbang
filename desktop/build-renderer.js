// Bangun frontend sebagai halaman statis, lalu salin ke ./renderer.
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const frontend = path.join(__dirname, "..", "frontend");
const output = path.join(frontend, "out");
const renderer = path.join(__dirname, "renderer");

execSync("npx next build", {
  cwd: frontend,
  stdio: "inherit",
  env: {
    ...process.env,
    DESKTOP: "1",
    NEXT_PUBLIC_API_BASE_URL: "app://jembatan/api",
    NEXT_PUBLIC_APP_MODE: "production",
    NEXT_PUBLIC_DEVICE_API_TOKEN: "",
  },
});

fs.rmSync(renderer, { recursive: true, force: true });
fs.cpSync(output, renderer, { recursive: true });
// Service worker tidak dipakai di desktop.
fs.rmSync(path.join(renderer, "sw.js"), { force: true });
