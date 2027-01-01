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
