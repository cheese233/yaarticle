defmodule ArticleWeb.Plugs.RequireAdmin do
  import Plug.Conn
  import Phoenix.Controller

  def init(opts), do: opts

  def call(conn, _opts) do
    if get_session(conn, :admin_authenticated) == true do
      conn
    else
      conn
      |> put_flash(:error, "请先登录管理后台")
      |> redirect(to: "/admin/login")
      |> halt()
    end
  end
end
