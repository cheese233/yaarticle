defmodule BeamJS.Phoenix.Socket do
  @moduledoc """
  Ready-to-mount Phoenix Socket exposing `BeamJS.Phoenix.Channel` on `"beam_js:*"`.

  In your Phoenix Endpoint:

      socket "/beam_js/socket", BeamJS.Phoenix.Socket,
        websocket: true,
        longpoll: false
  """

  use Phoenix.Socket

  channel "beam_js:*", BeamJS.Phoenix.Channel

  @impl true
  def connect(_params, socket, _connect_info) do
    {:ok, socket}
  end

  @impl true
  def id(_socket), do: nil
end
