# A new beginning · Happy New Year

A personal New Year wish built with HTML, CSS, and JavaScript: neon lime typography, a terminal-inspired photo gallery, a thoughtful apology note, and a countdown to the next New Year at the visitor’s local midnight. The default portrait draws itself character by character in ASCII. Replay it, pause the animation, or switch to a blended view or the original photo.

GSAP powers the page transitions and is included locally. Fonts are also hosted in the project. No framework, package installation, API keys, CDN connection, or server is needed on GitHub Pages.

## Preview locally

Install [Node.js](https://nodejs.org/) 20 or newer, then run:

```sh
npm run dev
```

Open **http://localhost:4173**. Use the local server instead of opening `index.html` directly, because browsers restrict module scripts and loading the photo manifest from `file://` URLs.

## Add your photos

1. Put your photos in **`images/`**. Subfolders work too. Supported extensions are JPG, JPEG, PNG, WebP, GIF, and AVIF, including uppercase extensions.
2. For the local preview, run `npm run photos` after adding or renaming photos, then refresh the page. Restarting `npm run dev` also refreshes the gallery.
3. For GitHub Pages, commit and push your photos. The deployment workflow discovers them automatically.

Photos are naturally sorted by filename, so names such as `01-midnight.jpg`, `02-friends.jpg`, and `03-fireworks.jpg` give you control over the order. Spaces and Unicode characters are supported. The generated **`images/manifest.json`** connects the folder to the website; there is no need to edit it by hand.

The **Add a memory** button previews photos in the current browser session. To include them permanently on the published site, put the files in `images/` and push them to the repository.

## Publish on GitHub Pages

1. Add the project files to [AyushSonuu/wish](https://github.com/AyushSonuu/wish), including **`.github/workflows/deploy.yml`** and your **`images/`** folder.
2. In the repository, open **Settings → Pages → Build and deployment → Source**, and choose **GitHub Actions**.
3. Push to **`main`** or **`master`**. You can also launch **Deploy to GitHub Pages** from the Actions tab.
4. Wait for the workflow to finish. Your site URL appears under **Settings → Pages** and in the deployment job.

The workflow runs `npm run build` to refresh the gallery and copy the website into `dist/`, then publishes that artifact. Relative asset paths support the repository URL **https://ayushsonuu.github.io/wish/**. You do not need to commit `dist/`.

## Customize

- **`index.html`** — headings, messages, and page content.
- **`css/`** — colors, layout, typography, and decorative animation.
- **`js/app.js`** — gallery controls and celebration behavior.
- **`js/ascii-renderer.js`** — the photo-to-ASCII canvas effect.

The apology and New Year wish live directly in `index.html`, so you can personalize them without touching the animation code. The year and countdown update automatically.

Run `npm run build` to make a fresh static release in `dist/` for another static host.

## Included third-party assets

- **GSAP** is vendored in `js/vendor/gsap.min.js`. Its original copyright and [license notice](https://gsap.com/standard-license/) are retained.
- **DM Sans** and **IBM Plex Mono** are included in `css/fonts/` under the SIL Open Font License. Each font’s license is included alongside the WOFF2 files.
