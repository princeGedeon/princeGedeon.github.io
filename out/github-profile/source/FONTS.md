# Typography sources

Display: **DM Serif Display**. Supporting text: **Lato**.
Both are distributed under the SIL Open Font License 1.1.

- [DM Serif Display font and license](https://github.com/google/fonts/tree/main/ofl/dmserifdisplay)
- [Lato font and license](https://github.com/google/fonts/tree/main/ofl/lato)

The published SVGs contain outlined glyphs, not font files or external font
requests. This keeps the chosen typography consistent on GitHub and offline.
Text alternatives remain in the README, SVG titles and accessible labels.

Editable drawings live here. Regenerate the published `assets/` with
`node scripts/build-profile-type.mjs <font-directory>` from the portfolio root.
The directory must contain `DMSerifDisplay-Regular.ttf` and `Lato-Regular.ttf`.
The generation dependency is already available in the portfolio. No build step
is needed in the GitHub profile repository.
