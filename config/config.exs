import Config

config :article, ArticleWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  http: [ip: {127, 0, 0, 1}, port: 4000],
  pubsub_server: Article.PubSub,
  secret_key_base:
    "beam_js_article_dev_secret_key_base_0123456789abcdef0123456789abcdef",
  render_errors: [formats: [html: ArticleWeb.ErrorHTML], layout: false],
  live_view: [signing_salt: "beam_js_lv"]

config :beam_js_phoenix,
  allowed_aliases: [BeamJS.JS, BeamJS.DOM]

config :pnpm,
  version: "12.31.0",
  dev: [
    args: ~w(--filter @article/assets dev),
    cd: Path.expand("..", __DIR__),
    ensure_deps: true
  ],
  assets: [
    args: ~w(--filter @article/assets build),
    cd: Path.expand("..", __DIR__),
    ensure_deps: true
  ],
  build: [
    args: ~w(run build),
    cd: Path.expand("..", __DIR__),
    ensure_deps: true
  ],
  test: [
    args: ~w(run test),
    cd: Path.expand("..", __DIR__),
    ensure_deps: true
  ],
  install: [
    args: ~w(install),
    cd: Path.expand("..", __DIR__)
  ]

import_config "#{config_env()}.exs"
