# Contributing to BadgeVeil

## Reproduce a problem safely

Start with [the synthetic badge](examples/demo-badge.png). If the problem needs a different PNG, create one from scratch with fictional fields. A small script that generates the image is especially useful for chunk-order or encoding bugs.

Use synthetic PNGs only in issues, tests and pull requests. Keep real credentials, verification links and personal details out of attachments, including cleaned copies. Check screenshots, terminal prompts and JSON reports for sensitive filenames and paths. Replace them with names like `input/sample.png`.

## Test a change

Use Node.js 22.12.0 or newer. From the repository root, run `npm ci`, then `npm run check` and `npm test`.

- For PNG or CLI fixes, add a regression test under `test/`. Check that originals stay untouched and reports never include metadata values.
- For browser changes, keep English and Chinese text in sync in `web/copy.mjs`. Check both languages on narrow and wide screens.
- If the engine, web app or bundled sample changes, run `npm run build` and include the regenerated `BadgeVeil.html`. Edit the source files directly. The build calculates the offline app’s content security policy.
- Test the rebuilt app with `npm run test:web`. Install Chromium once with `npx playwright install chromium`, or set `BADGEVEIL_CHANNEL=chrome` to use an existing Chrome installation.

In your pull request, describe the behavior before and after the change, the checks you ran and any limits on what you could test.
