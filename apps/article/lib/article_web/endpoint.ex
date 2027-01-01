defmodule ArticleWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :article

  socket "/beam_js/socket", BeamJS.Phoenix.Socket,
    websocket: true,
    longpoll: false

  plug Plug.Static,
    at: "/",
    from: :article,
    gzip: false,
    only: ~w(assets)

  plug Plug.Parsers,
    parsers: [:urlencoded, :multipart, :json],
    pass: ["*/*"],
    json_decoder: Jason

  plug ArticleWeb.Router
end
