require BeamJS

ast_json =
  BeamJS.compile module: BeamJS.BrowserDemo,
                 entry: {:main, 0},
                 extra_modules: [BeamJS.JS, BeamJS.DOM],
                 format: :json do
    alias BeamJS.DOM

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

      tick_el = DOM.get_element_by_id("beam-ticks")
      _ticker_pid = spawn(fn -> ticker_actor(0, tick_el) end)

      DOM.set_text(status_el, "BEAM VM Running (3 Elixir Actors)")
      :ok
    end
  end

out_path = Path.expand("src/app.ast.json", __DIR__)
File.mkdir_p!(Path.dirname(out_path))
File.write!(out_path, ast_json)
IO.puts("Generated #{out_path} (#{byte_size(ast_json)} bytes ESTree AST JSON)")
