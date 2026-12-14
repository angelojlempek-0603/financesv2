import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Minhas Finanças",
    short_name: "Finanças",
    description: "Análise das suas contas conectadas pela Pluggy",
    start_url: "/",
    display: "standalone",
    background_color: "#f6dde2",
    theme_color: "#5a1a2b",
    lang: "pt-BR",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
