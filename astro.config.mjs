// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import vercel from '@astrojs/vercel';
import react from '@astrojs/react';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import keystatic from '@keystatic/astro';

// https://astro.build/config
export default defineConfig({
  site: process.env.SITE_URL || 'https://giasutoan.vn',
  output: 'static',
  adapter: vercel(),
  security: {
    // Tắt kiểm tra Origin mặc định của Astro 5 để không chặn FormData POST khi domain Vercel khác SITE_URL
    checkOrigin: false,
  },
  integrations: [
    react(),
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/admin/') && !page.includes('/keystatic') && !page.includes('/cham-bai'),
    }),
    keystatic(),
  ],
  vite: {
    // Ép kiểu: Astro 5 dùng Vite 6, plugin Tailwind khai báo kiểu của Vite 7
    plugins: [/** @type {any} */ (tailwindcss())],
    optimizeDeps: {
      exclude: ['@keystatic/astro/api'],
    },
  },
});
