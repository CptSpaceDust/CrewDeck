import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
export default defineConfig({
  root:"src/renderer",plugins:[react()],base:"/crewdeck-app/",
  build:{outDir:resolve(process.cwd(),"../crewdeck-app"),emptyOutDir:true,rollupOptions:{output:{manualChunks:{react:["react","react-dom","react/jsx-runtime"],supabase:["@supabase/supabase-js"],voice:["livekit-client"],icons:["lucide-react"],qrcode:["qrcode"]}}}}
});
