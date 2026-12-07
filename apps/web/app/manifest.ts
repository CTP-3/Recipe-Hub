// Web app manifest (served at /manifest.webmanifest). Makes Recipe Hub
// installable as a PWA, and its share_target puts "Recipe Hub" in the Android
// share sheet once installed: shared text/url/title arrive as a GET to
// /create, which looks for a TikTok link in them. Installing and sharing
// need HTTPS in production (localhost is exempt).
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Recipe Hub",
    short_name: "Recipe Hub",
    description: "Turn cooking videos into recipes and keep the ones you love.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F7F3E8",
    theme_color: "#0B6B3A",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: {
      action: "/create",
      method: "get",
      params: { title: "title", text: "text", url: "url" },
    },
  };
}
