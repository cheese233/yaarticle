defmodule BeamJS.JS do
  @compile {:no_warn_undefined, :beam_js_ffi}
  @moduledoc """
  Generic JS FFI primitives for interacting with browser/JS objects, methods,
  constructors, and Promises from Elixir code running on @beam-vm/runtime.
  """

  def global(), do: :beam_js_ffi.global()
  def window(), do: :beam_js_ffi.get_ref(:beam_js_ffi.global(), "window")
  def document(), do: :beam_js_ffi.get_ref(:beam_js_ffi.global(), "document")

  def get(obj, key), do: :beam_js_ffi.get(obj, key)
  def get_ref(obj, key), do: :beam_js_ffi.get_ref(obj, key)
  def set(obj, key, value), do: :beam_js_ffi.set(obj, key, value)
  def call(obj, method, args), do: :beam_js_ffi.call(obj, method, args)
  def new(ctor, args), do: :beam_js_ffi.new(ctor, args)
  def await(promise), do: :beam_js_ffi.await(promise)
  def send_after(pid, msg, ms), do: :beam_js_ffi.send_after(pid, msg, ms)
  def inspect(term), do: :beam_js_ffi.to_string(term)
  def log(term), do: :beam_js_ffi.console_log(term)
end
