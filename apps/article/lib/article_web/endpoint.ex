defmodule ArticleWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :article

  @session_options [
    store: :cookie,
    key: "_yaarticle_key",
    signing_salt: "yaarticle_salt",
    same_site: "Lax"
  ]

  socket "/live", Phoenix.LiveView.Socket,
    websocket: [connect_info: [session: @session_options]],
    longpoll: false

  socket "/beam_js/socket", BeamJS.Phoenix.Socket,
    websocket: true,
    longpoll: false

  plug Plug.Static,
    at: "/",
    from: :article,
    gzip: false,
    only: ~w(assets)

  if code_reloading? do
    plug Phoenix.CodeReloader
  end

  plug Plug.Parsers,
    parsers: [:urlencoded, :multipart, :json],
    pass: ["*/*"],
    json_decoder: Jason

  plug Plug.MethodOverride
  plug Plug.Head
  plug Plug.Session, @session_options
  plug ArticleWeb.Router
end
