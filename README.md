# A new beginning · Happy New Year

A compact, mobile-first wish and sincere apology on one screen. The full-screen portrait forms from small characters in scattered, flowing waves, then smoothly alternates between ASCII and photographic detail. Additional photos cycle automatically. The message is always visible: no dialogs or memory bank.

Built with HTML, CSS, JavaScript, and locally bundled GSAP and fonts. No package installation, API keys, or external CDN is needed.

## Preview

Install Node.js 20 or newer, then run:

~~~~sh
npm run dev
~~~~

Open **http://localhost:4173**. Use the server rather than opening index.html directly, because browser restrictions prevent module scripts and the gallery manifest from loading over file URLs.

## Add images

1. Put JPG, JPEG, PNG, WebP, GIF, or AVIF photos in **images/**. Subfolders, spaces, Unicode names, and uppercase extensions work.
2. Run **npm run photos** and refresh the local preview, or restart **npm run dev**.
3. Commit and push the images. The GitHub Actions build discovers them automatically.

Photos sort naturally by filename. Names such as 01-portrait.jpg and 02-memory.jpg control their order. The page cycles every 22 seconds, leaving time for character construction and the blend animation. There is no need to edit images/manifest.json manually.

## Music

The page includes a quiet original ambient score. Music starts automatically where the browser permits it. Scroll and swipe gestures also retry playback; browsers that require a tap start it on the first tap anywhere. No sound button is shown.

To use a song instead, put an MP3, M4A, OGG, WAV, or FLAC file in **music/**, then run **npm run photos** or push your changes. The first audio file in natural filename order becomes the soundtrack. The music/README.md file is only an instruction file and is excluded from the published site.

For the mood of this page, a soft piano instrumental or an instrumental version of **Iktara** works well.

## GitHub Pages

The workflow in **.github/workflows/static.yml** builds and deploys pushes to main or master. In [repository Pages settings](https://github.com/AyushSonuu/wish/settings/pages), select **GitHub Actions** as the source.

GitHub Pages is enabled for this repository with GitHub Actions as its source.

Once Pages is enabled and the deployment succeeds, the site address is **https://ayushsonuu.github.io/wish/**.

Run **npm run build** to create **dist/** for any static host. Relative asset paths support repository subpaths. The generated dist folder is not committed. Each build versions its asset URLs so a browser cannot mix cached JavaScript or styles from a previous release with the new page.

## Customize

- **index.html** — compact wish and apology text.
- **css/immersive.css** — the full-screen composition and phone layout.
- **js/app.js** — image cycling, music preference, and controls.
- **js/ascii-renderer.js** — character density, waving construction, and automatic blend.

The image crop is tuned for the included portrait. Adjust the normalized focus coordinates in the AsciiRenderer options in js/app.js to reframe another portrait. Generation starts across the image independently of this crop point. The displayed year updates automatically.

## Third-party assets

- GSAP is bundled in js/vendor/gsap.min.js, with its original copyright and [license notice](https://gsap.com/standard-license/).
- DM Sans and IBM Plex Mono are bundled in css/fonts/ under the SIL Open Font License. Both license files are included.
