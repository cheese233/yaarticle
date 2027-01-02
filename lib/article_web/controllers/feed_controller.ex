defmodule ArticleWeb.FeedController do
  use Phoenix.Controller, formats: [:xml, :html]

  alias Article.Store

  def rss(conn, _params) do
    posts = Store.list_posts(status: "published")
    base = base_url(conn)

    items =
      Enum.map_join(posts, "\n", fn p ->
        """
            <item>
              <title>#{escape_xml(p.title)}</title>
              <link>#{base}/posts/#{URI.encode_www_form(p.id)}</link>
              <guid>#{base}/posts/#{URI.encode_www_form(p.id)}</guid>
              <description>#{escape_xml(p.summary)}</description>
              <pubDate>#{p.published_at || p.updated_at || ""}</pubDate>
            </item>
        """
      end)

    xml = """
    <?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0">
      <channel>
        <title>YaArticle</title>
        <link>#{base}</link>
        <description>Phoenix LiveView + BeamJS Personal Blog</description>
    #{items}
      </channel>
    </rss>
    """

    conn
    |> put_resp_content_type("application/rss+xml")
    |> send_resp(200, xml)
  end

  def sitemap(conn, _params) do
    posts = Store.list_posts(status: "published")
    base = base_url(conn)

    urls =
      Enum.map_join(posts, "\n", fn p ->
        "  <url><loc>#{base}/posts/#{URI.encode_www_form(p.id)}</loc></url>"
      end)

    xml = """
    <?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      <url><loc>#{base}/</loc></url>
    #{urls}
    </urlset>
    """

    conn
    |> put_resp_content_type("application/xml")
    |> send_resp(200, xml)
  end

  def robots(conn, _params) do
    base = base_url(conn)

    txt = """
    User-agent: *
    Allow: /
    Disallow: /admin
    Sitemap: #{base}/sitemap.xml
    """

    conn
    |> put_resp_content_type("text/plain")
    |> send_resp(200, txt)
  end

  defp base_url(conn) do
    scheme = if conn.scheme == :https, do: "https", else: "http"
    port = if conn.port in [80, 443], do: "", else: ":#{conn.port}"
    "#{scheme}://#{conn.host}#{port}"
  end

  defp escape_xml(str) do
    str
    |> to_string()
    |> String.replace("&", "&amp;")
    |> String.replace("<", "&lt;")
    |> String.replace(">", "&gt;")
  end
end
