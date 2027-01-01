defmodule ArticleWeb.MediaController do
  use Phoenix.Controller, formats: [:html]

  def show(conn, %{"slug" => slug, "filename" => filename}) do
    case Article.Store.get_attachment(slug, filename) do
      {:ok, content_type, binary} ->
        conn
        |> put_resp_content_type(content_type)
        |> put_resp_header("cache-control", "public, max-age=31536000, immutable")
        |> send_resp(200, binary)

      {:error, :not_found} ->
        send_resp(conn, 404, "Not Found")
    end
  end
end
