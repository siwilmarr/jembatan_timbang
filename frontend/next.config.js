/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Aplikasi desktop memuat halaman statis dari disk (lihat ../desktop).
  ...(process.env.DESKTOP === "1" ? { output: "export" } : {}),
};

module.exports = nextConfig;
