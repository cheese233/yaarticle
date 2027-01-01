defmodule BeamJS.DOM do
  @compile {:no_warn_undefined, :beam_js_ffi}
  @moduledoc """
  Thin Elixir DOM wrapper built on top of `BeamJS.JS`.
  DOM events are forwarded as BEAM messages to the target process mailbox.
  """

  alias BeamJS.JS

  def query_selector(selector) do
    JS.call(JS.document(), "querySelector", [selector])
  end

  def get_element_by_id(id) do
    JS.call(JS.document(), "getElementById", [id])
  end

  def create_element(tag) do
    JS.call(JS.document(), "createElement", [tag])
  end

  def get_text(el) do
    JS.get(el, "textContent")
  end

  def set_text(el, text) do
    JS.set(el, "textContent", text)
  end

  def get_html(el) do
    JS.get(el, "innerHTML")
  end

  def set_html(el, html) do
    JS.set(el, "innerHTML", html)
  end

  def get_value(el) do
    JS.get(el, "value")
  end

  def set_value(el, value) do
    JS.set(el, "value", value)
  end

  def set_attr(el, name, value) do
    JS.call(el, "setAttribute", [name, value])
  end

  def get_attr(el, name) do
    JS.call(el, "getAttribute", [name])
  end

  def add_class(el, class_name) do
    class_list = JS.get_ref(el, "classList")
    JS.call(class_list, "add", [class_name])
  end

  def remove_class(el, class_name) do
    class_list = JS.get_ref(el, "classList")
    JS.call(class_list, "remove", [class_name])
  end

  def append_child(parent, child) do
    JS.call(parent, "appendChild", [child])
  end

  def clear(el) do
    JS.set(el, "innerHTML", "")
  end

  def on(el, event_name, pid) do
    :beam_js_ffi.add_event_listener(el, event_name, pid, :dom_event)
  end

  def on(el, event_name, pid, tag) do
    :beam_js_ffi.add_event_listener(el, event_name, pid, tag)
  end

  def ref(root, name) do
    JS.call(root, "querySelector", ["[data-ref=\"" <> name <> "\"]"])
  end

  def on_ref(root, name, event_name, pid, tag) do
    el = ref(root, name)
    on(el, event_name, pid, tag)
  end

  def bind_island(root, pid) do
    :beam_js_ffi.bind_island(root, pid)
  end

  def patch_slots(root, state) do
    :beam_js_ffi.patch_slots(root, state)
  end

  def cleanup(handle) do
    :beam_js_ffi.cleanup(handle)
  end
end
