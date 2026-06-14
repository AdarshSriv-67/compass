// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  site: 'https://onlinecompasslive.com',
  vite: {
    plugins: [tailwindcss()],
    // Allow ngrok / tunnel hostnames to reach the dev & preview servers.
    server: { allowedHosts: true },
    preview: { allowedHosts: true },
  },
});
