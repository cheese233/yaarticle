defmodule BeamJSPhoenix.TestEndpoint do
  use Phoenix.Endpoint, otp_app: :beam_js_phoenix
  socket "/beam_js/socket", BeamJS.Phoenix.Socket, websocket: true
end

defmodule BeamJSPhoenixTest do
  use ExUnit.Case
  import Phoenix.ChannelTest
  import Phoenix.LiveViewTest, only: [render_component: 2]

  @endpoint BeamJSPhoenix.TestEndpoint

  setup_all do
    Application.put_env(:beam_js_phoenix, BeamJSPhoenix.TestEndpoint,
      pubsub_server: BeamJSPhoenix.TestPubSub,
      secret_key_base: String.duplicate("a", 64)
    )

    start_supervised!({Phoenix.PubSub, name: BeamJSPhoenix.TestPubSub})
    start_supervised!(BeamJSPhoenix.TestEndpoint)
    :ok
  end

  setup do
    Application.delete_env(:beam_js_phoenix, :authorize)
    on_exit(fn -> Application.delete_env(:beam_js_phoenix, :authorize) end)
    :ok
  end

  test "Channel joins, responds to ping, and compiles remote Code.eval_string into ESTree AST" do
    {:ok, _, socket} =
      socket(BeamJS.Phoenix.Socket, nil, %{})
      |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval")

    ref = push(socket, "ping", %{})
    assert_reply ref, :ok, %{"status" => "pong"}

    ref2 = push(socket, "eval", %{"code" => "a = x + 1\na * 2", "vars" => ["x"]})
    assert_reply ref2, :ok, %{"module" => mod, "ast" => ast}

    assert String.starts_with?(mod, "Elixir.BeamJS.Eval.M")
    assert ast["type"] == "Program"
    assert ast["sourceType"] == "module"
  end

  test "Channel returns error on syntax errors or disallowed forms" do
    {:ok, _, socket} =
      socket(BeamJS.Phoenix.Socket, nil, %{})
      |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval")

    ref = push(socket, "eval", %{"code" => "require File; 1"})
    assert_reply ref, :error, %{"reason" => reason}
    assert reason =~ "disallowed form"
  end

  test "Channel respects custom :authorize callback" do
    Application.put_env(:beam_js_phoenix, :authorize, fn _topic, payload, _socket ->
      if payload["token"] == "secret", do: :ok, else: {:error, :unauthorized}
    end)

    assert {:error, %{reason: "unauthorized"}} =
             socket(BeamJS.Phoenix.Socket, nil, %{})
             |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval", %{})

    assert {:ok, _, _socket} =
             socket(BeamJS.Phoenix.Socket, nil, %{})
             |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval", %{"token" => "secret"})
  end

  test "HEEx beam_root component renders hook attributes and embedded ESTree AST" do
    html =
      render_component(&BeamJS.Phoenix.Components.beam_root/1,
        id: "demo-vm",
        socket: "/beam_js/socket",
        topic: "beam_js:eval",
        ast_json: ~s({"type":"Program","body":[]})
      )

    assert html =~ ~s(id="demo-vm")
    assert html =~ ~s(phx-hook="BeamJS")
    assert html =~ ~s(data-beam-socket="/beam_js/socket")
    assert html =~ ~s(data-beam-topic="beam_js:eval")
    assert html =~ ~s(type="application/beam-ast+json")
  end
end
