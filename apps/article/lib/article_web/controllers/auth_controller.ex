defmodule ArticleWeb.AuthController do
  use Phoenix.Controller, formats: [:html]
  import Plug.Conn

  def new(conn, _params) do
    csrf = get_csrf_token()
    error = Phoenix.Flash.get(conn.assigns[:flash] || %{}, :error)
    err_html = if error, do: ~s(<p class="mb-4 rounded-lg bg-tertiary-container/50 p-3 text-xs text-on-surface">#{error}</p>), else: ""

    html(conn, """
    <!doctype html>
    <html lang="zh-CN" data-theme="dark" data-accent="violet">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>管理员登录 · YaArticle</title>
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body class="mat-pastel flex min-h-screen items-center justify-center p-4 text-on-surface">
        <div class="mat-well w-full max-w-sm rounded-2xl p-6">
          <h1 class="mb-1 text-xl font-bold text-on-surface">YaArticle Studio</h1>
          <p class="mb-5 text-xs text-on-surface-variant">输入管理员密码进入 Livebook 风格 CMS 后台（开发默认: admin）</p>
          #{err_html}
          <form action="/admin/login" method="post" class="space-y-4">
            <input type="hidden" name="_csrf_token" value="#{csrf}" />
            <div>
              <label class="mb-1 block text-xs font-medium text-on-surface-variant">密码</label>
              <input type="password" name="password" autofocus required class="fluent-input w-full rounded-lg px-3 py-2 text-sm" placeholder="admin" />
            </div>
            <button type="submit" class="fluent-btn w-full rounded-lg bg-primary py-2 text-sm font-semibold text-on-primary">登录后台</button>
          </form>
          <div class="mt-4 text-center">
            <a href="/" class="text-xs text-on-surface-variant hover:underline">← 返回博客首页</a>
          </div>
        </div>
      </body>
    </html>
    """)
  end

  def create(conn, %{"password" => password}) do
    expected = System.get_env("ADMIN_PASSWORD") || Application.get_env(:article, :admin_password, "admin")

    if Plug.Crypto.secure_compare(password, expected) do
      conn
      |> put_session(:admin_authenticated, true)
      |> redirect(to: "/admin")
    else
      conn
      |> put_flash(:error, "密码错误")
      |> redirect(to: "/admin/login")
    end
  end

  def delete(conn, _params) do
    conn
    |> delete_session(:admin_authenticated)
    |> redirect(to: "/")
  end
end
