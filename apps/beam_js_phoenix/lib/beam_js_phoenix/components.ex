defmodule BeamJS.Phoenix.Components do
  @moduledoc """
  Phoenix HEEx components for mounting a browser BeamJS VM + LiveView Hook.
  """

  use Phoenix.Component

  attr :id, :string, required: true
  attr :hook, :string, default: "BeamJS"
  attr :socket, :string, default: "/beam_js/socket"
  attr :topic, :string, default: "beam_js:eval"
  attr :runtime_url, :string, default: nil
  attr :ast_json, :string, default: nil
  attr :class, :string, default: nil
  slot :inner_block

  @doc """
  Renders a container element wired to the `@beam-js/phoenix` LiveView Hook.

  Optionally embeds a pre-compiled ESTree AST JSON payload (`ast_json`) that
  the hook loads into the browser `BeamVM` automatically on mount.
  """
  def beam_root(assigns) do
    ~H"""
    <div
      id={@id}
      class={@class}
      phx-hook={@hook}
      data-beam-socket={@socket}
      data-beam-topic={@topic}
      data-beam-runtime={@runtime_url}
    >
      <script :if={@ast_json} type="application/beam-ast+json">
        <%= Phoenix.HTML.raw(@ast_json) %>
      </script>
      <%= render_slot(@inner_block) %>
    </div>
    """
  end
end
