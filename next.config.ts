import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker usa o build "standalone"; na Vercel o build padrão é o certo.
  output: process.env.VERCEL ? undefined : "standalone",
  outputFileTracingIncludes: { "/**": ["./clientes/**/*"] },
  poweredByHeader: false,
  // Importação de planilhas envia o arquivo por server action (padrão do Next: 1 MB)
  experimental: { serverActions: { bodySizeLimit: "16mb" } },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
      ],
    }];
  },
};

export default nextConfig;
