# YaArticle — Full-Stack Phoenix LiveView + BeamJS Blog & CMS

A Mix + pnpm monorepo powering **YaArticle**, a personal blog & interactive CMS built with **zero hand-written application JS**: all client UI logic is written in Elixir, compiled via `BeamJS` to ESTree AST, and executed inside a tree-shakeable browser BEAM VM.

## Architecture

### Phoenix Application (Root)

- **`lib/` & `assets/`** (`:article`, YaArticle Blog & CMS):
  - **Hybrid LiveView + BeamJS**: Phoenix LiveView soft navigation (`BlogLive.Index`, `BlogLive.Show`, `AdminLive.Index`, `AdminLive.Editor`) combined with declarative `BeamJS.Phoenix.Component` islands (`LikeButton`, `ElixirRepl`, `ThemeToggle`, `ArticleEnhancer`).
  - **Storage & Caching**: `Article.Store` behaviour with `Article.Store.CouchDB` (Erlang `:httpc`, attachments, MVCC `_rev`) and zero-container `Article.Store.Memory` (ETS fallback) + `Article.Cache` (ETS read cache with PubSub invalidation).
  - **AST-Safe Markdown + HEEx**: `Article.Cells` + `Article.Markdown` (`EarmarkParser` + `Makeup` Elixir highlighting + TOC extraction) safely expands `<.callout>`, `<.like_button>`, and `<.elixir_repl>` while never scanning fenced code blocks.
  - **Livebook-Style WYSIWYG Editor**: `/admin` CMS with session password auth (`ADMIN_PASSWORD`, dev default `admin`), cell-based inline editing & preview, Raw Markdown toggle, and LiveView image uploads to CouchDB attachments (`/media/:slug/:filename`).
  - **Design System**: Tokamak 4-layer materials (`mat-pastel`, `mat-frost`, `mat-well`, `mat-veil`) + Fluent Design 2 geometry + Material 3 Expressive Light/Dark & 3 accents (`violet`/`teal`/`amber`), styled with dual-stage **UnoCSS** (build-time in-memory generator + runtime `@unocss/runtime` sharing `uno.shared.ts`).
  - **SEO**: Dynamic `<title>`, `<meta description>`, OpenGraph, JSON-LD `BlogPosting`, `/rss.xml`, `/sitemap.xml`, and `/robots.txt`.

### Standalone Elixir Libraries (`libs/`, Hex-ready)

- **`libs/beam_js`**: Pure Elixir `.beam -> ESTree JS AST` AOT compiler (`BeamJS.AOT` with `try/catch`, OTP 29 bit-level binary matching, ESTree `loc` source tracking, call-graph DCE & named imports), `BeamJS.Kernel` subset, opt-in `BeamJS.JS`/`BeamJS.DOM` (including `bind_island/2`, `patch_slots/2`, `cleanup/1`), and `BeamJS.Eval.compile_string/2`.
- **`libs/beam_js_phoenix`**: Unified `BeamJS.Phoenix.Component` (`defserver` RPC split with optional `auth: :admin` & error/stacktrace passthrough + `defclient` LiveView-style `handle_event/3` & slot diffing), `<.beam_island>` SSR component, `BeamJS.Phoenix.Channel`, and `BeamJS.Phoenix.Socket`.
- **`libs/pnpm`**: Self-contained `pnpm` binary installer & runner modeled after `phoenixframework/esbuild` (`mix pnpm.install`, `mix pnpm <profile>`, automatic standalone binary download into `_build/`, auto `pnpm install`, and Phoenix `watchers` integration).

### JavaScript Packages (`packages/`)

- **`packages/runtime` (`@beam-vm/runtime`)**: Tree-shakeable pure JS/TS BEAM VM (`sideEffects: false`, individual named `bif_*` exports, Promise cooperative scheduler, tail-call trampoline, bit-level `BsMatchState`, and `BeamVM` BIF extension API).
- **`packages/bundler` (`@beam-vm/bundler`)**: ESTree `.ast.json` -> JS bundler plugins for **esbuild** and **Rollup / Vite**.
- **`packages/phoenix` (`@beam-vm/phoenix`)**: Inline VLQ SourceMap v3 emitter (`SimpleSourceMap`), native ESM `Blob`/URL AST loader (`loadEstreeAst`), `Elixir.Code.eval_string/1,2` & `:beam_js_server.call/3` extensions, and `createBeamJSIslandHook` (`phx-hook="BeamJSIsland"` with shared singleton VM + unmount cleanup).

## Quick Start

```bash
# 1. Install Elixir dependencies (optional: `mix setup` also pre-installs pnpm & builds assets)
mix deps.get

# 2. (Optional) Start CouchDB 3 for persistent storage
# On Windows with WSL 2.9.3+ (no Docker Desktop required, using wslc):
wslc run -d --name yaarticle-couchdb -p 5984:5984 \
  -e COUCHDB_USER=admin -e COUCHDB_PASSWORD=admin \
  -v yaarticle-couchdb-data:/opt/couchdb/data couchdb:3
# Or with Docker Compose:
docker compose up -d
# Then run with: ARTICLE_STORE=couchdb COUCHDB_URL=http://admin:admin@127.0.0.1:5984/yaarticle

# 3. Start everything with a single command (auto-downloads pnpm, installs JS deps,
#    watches TS/JS/CSS/Elixir templates, and starts Phoenix at http://localhost:4000/)
#    Admin CMS: http://localhost:4000/admin (default dev password: admin)
mix phx.server

# 4. Production asset build & digest / full test suites
mix assets.build          # Build all TS packages + minified JS/CSS assets
mix assets.deploy         # Build + phx.digest for production
mix compile --warnings-as-errors
mix test
mix pnpm test             # Run Vitest suites via managed pnpm
```
