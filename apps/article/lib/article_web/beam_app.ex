defmodule ArticleWeb.BeamApp do
  @moduledoc """
  Browser-side Elixir application compiled to ESTree AST JSON via `BeamJS.compile/2`.
  Runs 4 concurrent BEAM actors in the browser:
    1. Interactive REPL (`Code.eval_string/2` via Phoenix Channel remote compilation)
    2. Counter actor
    3. Todo list actor
    4. 250ms `receive ... after` ticker actor
  """

  require BeamJS

  def ast_json(runtime_import \\ "/assets/beam-js-runtime.js") do
    BeamJS.compile module: ArticleWeb.BrowserApp,
                   entry: {:main, 0},
                   extra_modules: [BeamJS.JS, BeamJS.DOM],
                   runtime_import: runtime_import,
                   format: :json do
      alias BeamJS.DOM
      alias BeamJS.JS

      def append_log(log_el, text) do
        li = DOM.create_element("li")
        DOM.set_text(li, text)
        DOM.append_child(log_el, li)
      end

      def counter_actor(count, val_el, log_el) do
        receive do
          {:inc_one, "click", _ev} ->
            next = count + 1
            DOM.set_text(val_el, to_string(next))
            append_log(log_el, "Actor received :inc_one -> " <> to_string(next))
            counter_actor(next, val_el, log_el)

          {:inc_five, "click", _ev} ->
            next = count + 5
            DOM.set_text(val_el, to_string(next))
            append_log(log_el, "Actor received :inc_five -> " <> to_string(next))
            counter_actor(next, val_el, log_el)

          {:reset, "click", _ev} ->
            DOM.set_text(val_el, "0")
            append_log(log_el, "Actor received :reset -> 0")
            counter_actor(0, val_el, log_el)
        end
      end

      def todo_actor(total, input_el, list_el, count_el, log_el) do
        receive do
          {:add_todo, "click", _ev} ->
            raw = DOM.get_value(input_el)

            if raw == "" do
              todo_actor(total, input_el, list_el, count_el, log_el)
            else
              next = total + 1
              li = DOM.create_element("li")
              DOM.set_text(li, "#" <> to_string(next) <> " " <> raw)
              DOM.append_child(list_el, li)
              DOM.set_value(input_el, "")
              DOM.set_text(count_el, to_string(next))
              append_log(log_el, "Todo added: " <> raw)
              todo_actor(next, input_el, list_el, count_el, log_el)
            end
        end
      end

      def repl_actor(step, bindings, input_el, out_el, bindings_el, log_el) do
        receive do
          {:run_repl, "click", _ev} ->
            code = DOM.get_value(input_el)

            if code == "" do
              repl_actor(step, bindings, input_el, out_el, bindings_el, log_el)
            else
              {result, next_bindings} = Code.eval_string(code, bindings)
              prev = DOM.get_text(out_el)

              entry =
                "iex(" <>
                  to_string(step) <>
                  ")> " <> code <> "\n=> " <> JS.inspect(result) <> "\n"

              DOM.set_text(out_el, prev <> entry)
              DOM.set_text(bindings_el, JS.inspect(next_bindings))
              DOM.set_value(input_el, "")
              append_log(log_el, "REPL eval #" <> to_string(step) <> " => " <> JS.inspect(result))
              repl_actor(step + 1, next_bindings, input_el, out_el, bindings_el, log_el)
            end

          {:reset_repl, "click", _ev} ->
            DOM.set_text(out_el, "")
            DOM.set_text(bindings_el, "[]")
            append_log(log_el, "REPL bindings cleared")
            repl_actor(1, [], input_el, out_el, bindings_el, log_el)
        end
      end

      def ticker_actor(ticks, tick_el) do
        receive do
          :stop ->
            :ok
        after
          250 ->
            next = ticks + 1
            DOM.set_text(tick_el, to_string(next))
            ticker_actor(next, tick_el)
        end
      end

      def main() do
        val_el = DOM.get_element_by_id("counter-value")
        log_el = DOM.get_element_by_id("event-log")
        status_el = DOM.get_element_by_id("vm-status")

        btn_inc1 = DOM.get_element_by_id("btn-inc-1")
        btn_inc5 = DOM.get_element_by_id("btn-inc-5")
        btn_reset = DOM.get_element_by_id("btn-reset")

        counter_pid = spawn(fn -> counter_actor(0, val_el, log_el) end)
        DOM.on(btn_inc1, "click", counter_pid, :inc_one)
        DOM.on(btn_inc5, "click", counter_pid, :inc_five)
        DOM.on(btn_reset, "click", counter_pid, :reset)

        todo_input = DOM.get_element_by_id("todo-input")
        todo_btn = DOM.get_element_by_id("todo-add")
        todo_list = DOM.get_element_by_id("todo-list")
        todo_count = DOM.get_element_by_id("todo-count")

        todo_pid = spawn(fn -> todo_actor(0, todo_input, todo_list, todo_count, log_el) end)
        DOM.on(todo_btn, "click", todo_pid, :add_todo)

        repl_input = DOM.get_element_by_id("repl-input")
        repl_run = DOM.get_element_by_id("repl-run")
        repl_reset = DOM.get_element_by_id("repl-reset")
        repl_out = DOM.get_element_by_id("repl-output")
        repl_bindings = DOM.get_element_by_id("repl-bindings")

        repl_pid =
          spawn(fn -> repl_actor(1, [], repl_input, repl_out, repl_bindings, log_el) end)

        DOM.on(repl_run, "click", repl_pid, :run_repl)
        DOM.on(repl_reset, "click", repl_pid, :reset_repl)

        tick_el = DOM.get_element_by_id("beam-ticks")
        _ticker_pid = spawn(fn -> ticker_actor(0, tick_el) end)

        DOM.set_text(status_el, "BEAM VM Running (4 Elixir Actors)")
        :ok
      end
    end
  end
end
