# PageCopy Website

Official marketing, documentation, privacy, and support site for **PageCopy** (`https://pagecopy.taskdrift.in`), built with **Astro**, **TypeScript**, and **Tailwind CSS** as a static site ready for **Vercel**.

## Structure

```text
website/
├── public/
│   ├── images/          # Optimized website image derivatives
│   ├── favicon.svg
│   └── robots.txt
├── src/
│   ├── components/      # Header, Footer, PopupShowcase
│   ├── content/         # Site constants and CTA config
│   ├── layouts/         # BaseLayout (SEO, OG tags, skip link)
│   ├── pages/           # /, /docs/, /privacy/, /support/
│   └── styles/          # Tailwind CSS v4 theme tokens
├── astro.config.mjs
├── package.json
└── tsconfig.json
```

## Development

```sh
cd website
npm install
npm run dev
```

## Type & Astro Checks

```sh
npm run check
```

## Production Build & Preview

```sh
npm run build
npm run preview
```

## Environment Variables

Copy `.env.example` to `.env` if you want to configure the Chrome Web Store URL:

- `PUBLIC_CHROME_WEB_STORE_URL` *(optional)*: When set to a valid `https://` URL, primary CTAs link to the Chrome Web Store listing. When unset, CTAs link to `/docs/#installation`.

## Vercel Deployment

1. Import the repository in Vercel and set the **Root Directory** to `pagecopy/website`.
2. Framework Preset: **Astro** (Build Command: `npm run build`, Output Directory: `dist`).
3. Add `PUBLIC_CHROME_WEB_STORE_URL` in Project Settings → Environment Variables once the store listing is live.
4. Add custom domain `pagecopy.taskdrift.in` in Vercel Project Settings → Domains and configure the corresponding DNS record at your DNS provider.
