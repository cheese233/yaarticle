defmodule ArticleWeb.Components.ArticleEnhancer do
  @moduledoc """
  Pure BeamJS article enhancement actor:
  Uses generic `BeamJS.JS` FFI (`Array.from(querySelectorAll)`, `navigator.clipboard.writeText`)
  to attach one-click Copy buttons to every `<pre><code>` block in an article.
  """

  use BeamJS.Phoenix.Component

  defclient attach_copy_buttons(pid) do
    arr_ctor = JS.get_ref(JS.global(), "Array")
    pre_nodes = JS.call(JS.document(), "querySelectorAll", [".article-prose pre"])
    pres = JS.call(arr_ctor, "from", [pre_nodes])
    attach_list(pres, 0, pid, [])
  end

  defclient attach_list([], _idx, _pid, cleanups), do: cleanups

  defclient attach_list([pre | rest], idx, pid, cleanups) do
    style = JS.get_ref(pre, "style")
    JS.set(style, "position", "relative")

    btn = DOM.create_element("button")
    DOM.set_text(btn, "Copy")
    DOM.set_attr(btn, "type", "button")

    DOM.set_attr(
      btn,
      "class",
      "fluent-btn absolute right-2 top-2 rounded-md bg-surface-container-high px-2 py-0.5 text-xs text-on-surface-variant"
    )

    DOM.append_child(pre, btn)
    cleanup = DOM.on(btn, "click", pid, {:copy_code, pre, btn})
    attach_list(rest, idx + 1, pid, [cleanup | cleanups])
  end

  defclient loop_enhancer(cleanups) do
    receive do
      {{:copy_code, pre, btn}, "click", _ev} ->
        code_el = JS.call(pre, "querySelector", ["code"])
        text = if is_nil(code_el), do: DOM.get_text(pre), else: DOM.get_text(code_el)

        try do
          nav = JS.get_ref(JS.window(), "navigator")
          clip = JS.get_ref(nav, "clipboard")
          JS.await(JS.call(clip, "writeText", [text]))
          DOM.set_text(btn, "Copied!")
        catch
          _, _ ->
            DOM.set_text(btn, "Copy failed")
        end

        loop_enhancer(cleanups)

      :unmount ->
        list_each(cleanups, fn c -> DOM.cleanup(c) end)
        :ok
    end
  end

  defclient mount(_root, _state) do
    spawn(fn ->
      cleanups = attach_copy_buttons(self())
      loop_enhancer(cleanups)
    end)
  end

  attr :id, :string, default: "article-enhancer"

  def article_enhancer(assigns) do
    ~H"""
    <.beam_island id={@id} module={__MODULE__} state={%{}} class="hidden">
      <span></span>
    </.beam_island>
    """
  end
end
