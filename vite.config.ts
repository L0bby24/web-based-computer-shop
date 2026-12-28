import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// GitHub Pages serves the site from /<repo-name>, so the deploy sets BASE_PATH=/web-based-computer-shop.
const base = (process.env.BASE_PATH ?? '') as '' | `/${string}`;

export default defineConfig({
	plugins: [tailwindcss(), sveltekit({ adapter: adapter({ fallback: '404.html' }), paths: { base } })]
});
