# AutoLingua

Translate React interfaces with Vite and local JSON dictionaries. Keep writing ordinary JSX. The plugin rewrites supported text into local lookups at build time. Only the optional translation command contacts a model.

## Try it without an API key

Use Node 22.12+ and an ESM React project. Install with `npm install @elunir/autolingua`. To test a checkout before release, run `npm ci && npm pack` in the package repository, then `npm install /absolute/path/to/elunir-autolingua-0.1.1.tgz` in your app.

Put AutoLingua before the React plugin in `vite.config.ts`.

```ts
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { autoLingua } from '@elunir/autolingua/vite'

export default defineConfig({ plugins: [autoLingua(), react()] })
```

Create `autolingua.json` in your app root. Run commands from this directory. If you change `dir`, pass the same value to `autoLingua({ dir: '...' })`.

```json
{
  "dir": "src",
  "out": "locales",
  "source": "en",
  "languages": ["es"],
  "dailyLimit": 0
}
```

Try this component in `src/App.tsx`.

```tsx
export default function App() {
  const name = 'Ana'
  return <main><p>{`Hello ${name}`}</p><button>Save changes</button></main>
}
```

Run `npx autolingua extract` and inspect `locales/catalog.json`. Create `locales/es.json` manually or use the optional model workflow below.

```json
{
  "Hello {0}": "Hola {0}",
  "Save changes": "Guardar cambios"
}
```

In `src/main.tsx`, choose the dictionary before rendering.

```tsx
import { createRoot } from 'react-dom/client'
import { setDictionary, rtl } from '@elunir/autolingua'
import es from '../locales/es.json'
import App from './App'

const locale = 'es'
setDictionary(es)
document.documentElement.lang = locale
document.documentElement.dir = rtl(locale) ? 'rtl' : 'ltr'
createRoot(document.getElementById('root')!).render(<App />)
```

Expect “Hola Ana” and “Guardar cambios”. Missing keys show the source text. For language changes, call `setDictionary` and rerender or reload. Keep translated JSX inside render functions so it runs after initialization. The shared dictionary is intended for a browser or one fixed locale per process. Never switch it per concurrent SSR request. For explicit request-local lookups, use `createTranslator(dictionary)`. The helper `browserLocale(header, enabled, fallback)` matches a language header to enabled choices.

## Optional AI translation

1. Run `npx autolingua extract` after source changes. Review the catalog before sending it. Remove unwanted entries or mark their enclosing element with `data-no-translate` and extract again. Only reviewed project code should run in a job with credentials.
2. Set a positive `dailyLimit` in the config. Zero pauses requests. Optional `inputPerMillion` and `outputPerMillion` are prices in your chosen currency.
3. Set `AUTOLINGUA_ENDPOINT` to a full OpenAI-compatible chat completions URL, `AUTOLINGUA_MODEL` to a model ID and, if required, `AUTOLINGUA_API_KEY` through your shell or CI secret store. Use HTTPS or loopback HTTP. Keep credentials out of Vite client variables and source control.
4. Run `npx autolingua translate`, then `npx autolingua status`. Review and commit your dictionaries. Edit any entry to override it. Delete a key to retry it. Rebuild the app to include changes.

Only missing labels are submitted, up to 20 labels and 3,500 UTF-16 units per request. Model responses must be JSON with a `translations` array in input order. Checks cover placeholders, numbers, currency symbols, percentages and some unsafe markup. Review meaning and order yourself. No HTML rendering is required.

Exit codes are 0 for success, 1 for errors and 2 for incomplete coverage. The next invocation resumes missing entries. Failed calls count toward the UTC daily limit. Keep `.autolingua/` private and persistent on one machine. Independent CI runners have independent counters. Remove a stale `translate.lock` only after confirming no translation is running. Avoid editing dictionaries while translation runs. Cost is a cumulative estimate based on reported usage and configured prices. Missing usage or prices contribute zero. Use provider controls for a hard spending cap.

## Scope

- Scans JSX and TSX text, selected accessible labels, titles, placeholders, conditionals and simple interpolated strings. A template like `Hello ${name}` sends the pattern `Hello {0}`. Expressions and runtime names stay local. Hardcoded literals can still contain private text.
- Skips code blocks, implicit option values, opt-out subtrees, test and story files, and several non-UI patterns. Extraction uses heuristics. Matching source strings share one translation. Split markup, plurals and context-specific messages may need manual handling.
- The Node entry point `@elunir/autolingua/node` exports `extract`, `batches`, `translateBatch` and `openAICompatible`. Custom providers implement the exported `Provider` type. Pass only reviewed labels when using these APIs directly.
- No hosted account, analytics, background daemon or app-specific backend is required. Tested with React 19 and Vite 7.

## Maintainers

Run `npm ci`, `npm test`, and `npm pack --dry-run`. Confirm the npm account has publishing rights for the scope with `npm whoami` and the account settings. From a clean checkout, run `npm publish --access public` when ready to release.

MIT licensed.

## Troubleshooting and safe upgrades

See the [security policy](./SECURITY.md) and [changes](./CHANGELOG.md). Use relative paths within your project. If a translation run stops after a manual edit, inspect the dictionary and rerun the command. The original request still counts against the daily limit. For an oversized response, use a smaller reviewed catalog or configure the model to respond concisely.

The browser entry point has no imports. TypeScript parses JSX at build time and MagicString preserves source maps. Neither library is needed in the browser bundle.

For trusted releases, configure the npm GitHub publisher for Elunir/autolingua and publish.yml. A maintainer updates .github/release-version on main to match package.json after testing. The workflow requires a public repository, runs the tests again, and requests provenance through GitHub OIDC. Do not store npm tokens in the repository.
