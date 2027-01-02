defmodule ArticleWeb.LiveAuth do
  import Phoenix.Component
  import Phoenix.LiveView

  def on_mount(:public, _params, session, socket) do
    socket =
      socket
      |> assign(:is_admin, session["admin_authenticated"] == true)
      |> assign(:current_path, "/")
      |> attach_hook(:track_path, :handle_params, fn _params, uri, s ->
        {:cont, assign(s, :current_path, URI.parse(uri).path || "/")}
      end)

    {:cont, socket}
  end

  def on_mount(:require_admin, _params, session, socket) do
    if session["admin_authenticated"] == true do
      socket =
        socket
        |> assign(:is_admin, true)
        |> assign(:current_path, "/admin")
        |> attach_hook(:track_path, :handle_params, fn _params, uri, s ->
          {:cont, assign(s, :current_path, URI.parse(uri).path || "/admin")}
        end)

      {:cont, socket}
    else
      {:halt, redirect(socket, to: "/admin/login")}
    end
  end
end
