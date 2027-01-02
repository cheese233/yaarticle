import Config

config :article, ArticleWeb.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: 4000],
  check_origin: false,
  code_reloader: true,
  debug_errors: true,
  watchers: [
    pnpm: {Pnpm, :install_and_run, [:dev, []]}
  ]
