defmodule ArticleWebTest do
  use ExUnit.Case
  import Plug.Test
  import Phoenix.ChannelTest

  @endpoint ArticleWeb.Endpoint

  test "GET / renders the Phoenix BeamJS + REPL page with embedded ESTree AST" do
    conn =
      conn(:get, "/")
      |> ArticleWeb.Endpoint.call(ArticleWeb.Endpoint.init([]))

    assert conn.status == 200
    assert conn.resp_body =~ "Article — BeamJS + Phoenix"
    assert conn.resp_body =~ ~s(data-beam-socket="/beam_js/socket")
    assert conn.resp_body =~ ~s(data-beam-topic="beam_js:eval")
    assert conn.resp_body =~ ~s(type="application/beam-ast+json")
    assert conn.resp_body =~ ~s(src="/assets/main.js")
    assert conn.resp_body =~ "repl-input"
  end

  test "GET /favicon.ico returns clean 404 without crashing" do
    conn =
      conn(:get, "/favicon.ico")
      |> ArticleWeb.Endpoint.call(ArticleWeb.Endpoint.init([]))

    assert conn.status == 404
    assert conn.resp_body == "Not Found"
  end

  test "ArticleWeb.Endpoint serves BeamJS.Phoenix.Channel for remote Code.eval_string" do
    {:ok, _, socket} =
      socket(BeamJS.Phoenix.Socket, nil, %{})
      |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval")

    ref =
      push(socket, "eval", %{
        "code" => "x = 21\nx * 2",
        "vars" => [],
        "aliases" => ["BeamJS.DOM"]
      })

    assert_reply ref, :ok, %{"module" => mod, "ast" => ast}
    assert String.starts_with?(mod, "Elixir.BeamJS.Eval.M")
    assert ast["type"] == "Program"
  end
end
