defmodule BeamJSPhoenix.TestEndpoint do
  use Phoenix.Endpoint, otp_app: :beam_js_phoenix
  socket "/beam_js/socket", BeamJS.Phoenix.Socket, websocket: true
end

defmodule BeamJSPhoenix.TestIsland do
  use BeamJS.Phoenix.Component

  defserver add_one(n) do
    n + 1
  end

  defserver boom(_x) do
    raise "server exploded"
  end

  defserver secret_op(_x), auth: :admin do
    "admin_ok"
  end

  defclient handle_event("inc", _params, state) do
    case add_one(map_get(state, :count, 0)) do
      {:ok, next} -> map_put(state, :count, next)
      {:error, _} -> state
    end
  end

  attr :count, :integer, default: 0

  def counter(assigns) do
    ~H"""
    <.beam_island id="test-island" module={__MODULE__} state={%{count: @count}}>
      <button beam-click="inc"><span beam-text="count"><%= @count %></span></button>
    </.beam_island>
    """
  end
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

  test "BeamJS.Phoenix.Component renders SSR beam_island and dispatches defserver with error passthrough & auth" do
    html = render_component(&BeamJSPhoenix.TestIsland.counter/1, count: 5)
    assert html =~ ~s(phx-hook="BeamJSIsland")
    assert html =~ ~s(phx-update="ignore")
    assert html =~ ~s(beam-click="inc")
    assert html =~ ~s(type="application/beam-ast+json")

    {:ok, _, socket} =
      socket(BeamJS.Phoenix.Socket, nil, %{})
      |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval")

    mod_str = Atom.to_string(BeamJSPhoenix.TestIsland)

    # 1. Public defserver succeeds
    ref1 = push(socket, "server_action", %{"module" => mod_str, "action" => "add_one", "args" => [41]})
    assert_reply ref1, :ok, %{"result" => 42}

    # 2. Server exception passes through with message & stacktrace
    ref2 = push(socket, "server_action", %{"module" => mod_str, "action" => "boom", "args" => [1]})
    assert_reply ref2, :error, %{"type" => "RuntimeError", "message" => "server exploded", "stacktrace" => stack}
    assert is_binary(stack) and byte_size(stack) > 0

    # 3. Admin-only defserver rejects anonymous socket
    ref3 = push(socket, "server_action", %{"module" => mod_str, "action" => "secret_op", "args" => [1]})
    assert_reply ref3, :error, %{"message" => msg}
    assert msg =~ "unauthorized"
  end
end
