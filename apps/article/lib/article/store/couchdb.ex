defmodule Article.Store.CouchDB do
  @moduledoc """
  Pure HTTP+JSON CouchDB 3 adapter using Erlang `:httpc` + `Jason`.
  Supports `_id` = slug, `_rev` optimistic concurrency, Mango `_find`, and
  native CouchDB document attachments.
  """

  @behaviour Article.Store

  alias Article.Post

  defp base_url do
    raw =
      System.get_env("COUCHDB_URL") ||
        Application.get_env(:article, :couchdb_url, "http://admin:admin@127.0.0.1:5984")

    uri = URI.parse(String.trim_trailing(raw, "/"))

    case uri.path do
      path when is_binary(path) and path not in ["", "/"] ->
        db = String.trim_leading(path, "/")
        base = URI.to_string(%{uri | path: nil})
        {base, db}

      _ ->
        db = System.get_env("COUCHDB_DB") || Application.get_env(:article, :couchdb_db, "yaarticle")
        {URI.to_string(%{uri | path: nil}), db}
    end
  end

  def ensure_db! do
    {base, db} = base_url()
    _ = request(:put, "#{base}/#{db}", "", "application/json")
    :ok
  end

  @impl true
  def list_posts(opts \\ []) do
    ensure_db!()
    {base, db} = base_url()
    status = Keyword.get(opts, :status)
    tag = Keyword.get(opts, :tag)
    query = Keyword.get(opts, :query)

    case request(:get, "#{base}/#{db}/_all_docs?include_docs=true", nil, "application/json") do
      {:ok, 200, body} ->
        Jason.decode!(body)["rows"]
        |> Enum.map(& &1["doc"])
        |> Enum.filter(&(&1["type"] == "post"))
        |> Enum.map(&Post.from_doc/1)
        |> filter_posts(status, tag, query)
        |> Enum.sort_by(&(&1.published_at || &1.updated_at || ""), :desc)

      _ ->
        []
    end
  end

  @impl true
  def get_post(slug) do
    ensure_db!()
    {base, db} = base_url()

    case request(:get, "#{base}/#{db}/#{URI.encode_www_form(slug)}", nil, "application/json") do
      {:ok, 200, body} -> {:ok, body |> Jason.decode!() |> Post.from_doc()}
      _ -> {:error, :not_found}
    end
  end

  @impl true
  def save_post(%Post{} = post) do
    ensure_db!()
    {base, db} = base_url()
    doc = Post.to_doc(post)
    payload = Jason.encode!(doc)

    case request(:put, "#{base}/#{db}/#{URI.encode_www_form(post.id)}", payload, "application/json") do
      {:ok, code, body} when code in [200, 201] ->
        resp = Jason.decode!(body)
        {:ok, %{post | rev: resp["rev"]}}

      {:ok, 409, _} ->
        {:error, :conflict}

      {:ok, code, body} ->
        {:error, "CouchDB error #{code}: #{body}"}

      {:error, reason} ->
        {:error, reason}
    end
  end

  @impl true
  def delete_post(slug, rev) do
    ensure_db!()
    {base, db} = base_url()

    rev =
      rev ||
        case get_post(slug) do
          {:ok, p} -> p.rev
          _ -> nil
        end

    if rev do
      url = "#{base}/#{db}/#{URI.encode_www_form(slug)}?rev=#{URI.encode_www_form(rev)}"

      case request(:delete, url, nil, "application/json") do
        {:ok, code, _} when code in [200, 202] -> :ok
        {:ok, code, body} -> {:error, "CouchDB delete failed #{code}: #{body}"}
        err -> err
      end
    else
      {:error, :not_found}
    end
  end

  @impl true
  def increment_likes(slug) do
    with {:ok, post} <- get_post(slug),
         {:ok, saved} <- save_post(%{post | likes: post.likes + 1}) do
      {:ok, saved.likes}
    end
  end

  @impl true
  def put_attachment(slug, filename, content_type, binary) do
    ensure_db!()
    {base, db} = base_url()

    with {:ok, post} <- get_post(slug) do
      url =
        "#{base}/#{db}/#{URI.encode_www_form(slug)}/#{URI.encode_www_form(filename)}?rev=#{URI.encode_www_form(post.rev)}"

      case request(:put, url, binary, content_type) do
        {:ok, code, _} when code in [200, 201] ->
          {:ok, "/media/#{URI.encode_www_form(slug)}/#{URI.encode_www_form(filename)}"}

        {:ok, code, body} ->
          {:error, "CouchDB attachment error #{code}: #{body}"}

        err ->
          err
      end
    end
  end

  @impl true
  def get_attachment(slug, filename) do
    ensure_db!()
    {base, db} = base_url()
    url = "#{base}/#{db}/#{URI.encode_www_form(slug)}/#{URI.encode_www_form(filename)}"

    case request_raw(:get, url) do
      {:ok, 200, content_type, body} -> {:ok, content_type, body}
      _ -> {:error, :not_found}
    end
  end

  defp filter_posts(posts, status, tag, query) do
    posts
    |> then(fn list -> if status, do: Enum.filter(list, &(&1.status == status)), else: list end)
    |> then(fn list -> if tag && tag != "", do: Enum.filter(list, &(tag in &1.tags)), else: list end)
    |> then(fn list ->
      if query && String.trim(query) != "" do
        q = String.downcase(String.trim(query))

        Enum.filter(list, fn p ->
          String.contains?(String.downcase(p.title), q) or
            String.contains?(String.downcase(p.summary), q) or
            String.contains?(String.downcase(p.body), q)
        end)
      else
        list
      end
    end)
  end

  defp request(method, url, body, content_type) do
    :inets.start()
    {clean_url, headers} = extract_auth(url)
    char_url = String.to_charlist(clean_url)

    req =
      case {method, body} do
        {m, nil} when m in [:put, :post, :patch] ->
          {char_url, headers, String.to_charlist(content_type), ""}

        {_, nil} ->
          {char_url, headers}

        {_, bin} ->
          {char_url, headers, String.to_charlist(content_type), bin}
      end

    case :httpc.request(method, req, [timeout: 5000], body_format: :binary) do
      {:ok, {{_, code, _}, _resp_headers, resp_body}} -> {:ok, code, resp_body}
      {:error, reason} -> {:error, reason}
    end
  end

  defp request_raw(:get, url) do
    :inets.start()
    {clean_url, headers} = extract_auth(url)

    case :httpc.request(:get, {String.to_charlist(clean_url), headers}, [timeout: 5000],
           body_format: :binary
         ) do
      {:ok, {{_, code, _}, resp_headers, resp_body}} ->
        ct =
          resp_headers
          |> Enum.find_value("application/octet-stream", fn {k, v} ->
            if String.downcase(List.to_string(k)) == "content-type", do: List.to_string(v)
          end)

        {:ok, code, ct, resp_body}

      {:error, reason} ->
        {:error, reason}
    end
  end

  defp extract_auth(url) do
    uri = URI.parse(url)

    case uri.userinfo do
      nil ->
        {url, []}

      userinfo ->
        encoded = Base.encode64(userinfo)
        clean = URI.to_string(%{uri | userinfo: nil})
        {clean, [{~c"authorization", String.to_charlist("Basic " <> encoded)}]}
    end
  end
end
