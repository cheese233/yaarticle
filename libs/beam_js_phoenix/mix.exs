defmodule BeamJSPhoenix.MixProject do
  use Mix.Project

  @version "0.1.0"

  def project do
    [
      app: :beam_js_phoenix,
      version: @version,
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      description: description(),
      package: package(),
      deps: deps()
    ]
  end

  def application do
    [
      extra_applications: [:logger]
    ]
  end

  defp deps do
    [
      {:beam_js, "~> 0.1"},
      {:phoenix, "~> 1.8"},
      {:phoenix_live_view, "~> 1.1"},
      {:jason, "~> 1.4"}
    ]
  end

  defp description do
    "Phoenix LiveView & Channel integration for BeamJS interactive islands."
  end

  defp package do
    [
      licenses: ["MIT"],
      links: %{"GitHub" => "https://github.com/cheese233/yaarticle"},
      files: ~w(lib mix.exs)
    ]
  end
end
