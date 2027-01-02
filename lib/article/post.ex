defmodule Article.Post do
  @moduledoc """
  Document struct for a blog post stored in CouchDB (or the in-memory store).
  Uses `id` (`_id`) as the URL slug and `rev` (`_rev`) for optimistic concurrency.
  """

  defstruct [
    :id,
    :rev,
    title: "",
    summary: "",
    body: "",
    tags: [],
    status: "draft",
    likes: 0,
    published_at: nil,
    updated_at: nil,
    attachments: %{}
  ]

  @type t :: %__MODULE__{
          id: String.t(),
          rev: String.t() | nil,
          title: String.t(),
          summary: String.t(),
          body: String.t(),
          tags: [String.t()],
          status: String.t(),
          likes: non_neg_integer(),
          published_at: String.t() | nil,
          updated_at: String.t() | nil,
          attachments: map()
        }

  def slugify(str) when is_binary(str) do
    str
    |> String.downcase()
    |> String.replace(~r/[^\p{L}\p{N}\s-]/u, "")
    |> String.trim()
    |> String.replace(~r/[\s_]+/, "-")
    |> case do
      "" -> "post-#{System.unique_integer([:positive])}"
      slug -> slug
    end
  end

  def to_doc(%__MODULE__{} = post) do
    base = %{
      "_id" => post.id,
      "type" => "post",
      "title" => post.title,
      "summary" => post.summary,
      "body" => post.body,
      "tags" => post.tags,
      "status" => post.status,
      "likes" => post.likes || 0,
      "published_at" => post.published_at,
      "updated_at" => post.updated_at || DateTime.utc_now() |> DateTime.to_iso8601()
    }

    if post.rev, do: Map.put(base, "_rev", post.rev), else: base
  end

  def from_doc(doc) when is_map(doc) do
    %__MODULE__{
      id: doc["_id"] || doc["id"],
      rev: doc["_rev"] || doc["rev"],
      title: doc["title"] || "",
      summary: doc["summary"] || "",
      body: doc["body"] || "",
      tags: List.wrap(doc["tags"] || []),
      status: doc["status"] || "draft",
      likes: doc["likes"] || 0,
      published_at: doc["published_at"],
      updated_at: doc["updated_at"],
      attachments: doc["_attachments"] || %{}
    }
  end
end
