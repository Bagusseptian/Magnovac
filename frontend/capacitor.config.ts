import type { CapacitorConfig } from "@capacitor/cli";

// APK membuka server Magnovac (API + WebSocket ada di server yang sama), bukan berkas lokal.
// Bangun ulang dengan CAP_SERVER_URL=https://domain-deploy setelah deploy.
const url = process.env.CAP_SERVER_URL;
if (!url) throw new Error("Isi CAP_SERVER_URL, mis. http://192.168.18.237:5173 atau https://domain-anda");

const config: CapacitorConfig = {
  appId: "id.tukangrongsok.magnovac",
  appName: "Magnovac",
  webDir: "dist",
  server: { url, cleartext: url.startsWith("http://") },
  // Android 15 menggambar aplikasi di balik status bar; tanpa ini jam/baterai menimpa menu atas.
  android: { adjustMarginsForEdgeToEdge: "auto" },
};

export default config;
