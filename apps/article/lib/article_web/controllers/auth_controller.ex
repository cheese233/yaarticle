defmodule ArticleWeb.AuthController do
  use Phoenix.Controller, formats: [:html]
  import Plug.Conn

  def new(conn, _params) do
    csrf = get_csrf_token()
    error = Phoenix.Flash.get(conn.assigns[:flash] || %{}, :error)
    err_html = if error, do: ~s(<div class="fui-MessageBar fui-MessageBar--error !my-0 mb-4 text-xs">#{error}</div>), else: ""

    html(conn, """
    <!doctype html>
    <html lang="zh-CN" data-theme="light" data-accent="violet">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>管理员登录 · YaArticle</title>
        <link rel="stylesheet" href="/assets/app.css" />
      </head>
      <body class="mat-pastel flex min-h-screen items-center justify-center p-4 text-on-surface">
        <div class="fui-Card w-full max-w-sm !p-6">
          <div>
            <span class="fui-Badge fui-Badge--tint mb-2">YaArticle Studio</span>
            <h1 class="text-xl font-bold text-on-surface">登录管理后台</h1>
            <p class="mt-1 text-xs text-on-surface-variant">输入管理员密码进入 Livebook 风格 CMS 编辑器（开发默认: admin）</p>
          </div>
          #{err_html}
          <form action="/admin/login" method="post" class="space-y-4">
            <input type="hidden" name="_csrf_token" value="#{csrf}" />
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-on-surface-variant">密码</label>
              <div class="fui-Input">
                <input type="password" name="password" autofocus required class="fui-Input__input" placeholder="admin" />
              </div>
            </div>
            <button type="submit" class="fui-Button fui-Button--primary w-full">登录后台</button>
          </form>
          <div class="text-center">
            <a href="/" class="fui-Button fui-Button--subtle fui-Button--small">← 返回博客首页</a>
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
