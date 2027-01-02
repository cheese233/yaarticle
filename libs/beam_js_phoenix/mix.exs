defmodule BeamJSPhoenix.MixProject do
  use Mix.Project

  @version "0.1.0"
  @source_url "https://github.com/cheese233/yaarticle"

  def project do
    [
      app: :beam_js_phoenix,
      version: @version,
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      name: "BeamJS.Phoenix",
      description: description(),
      source_url: @source_url,
      homepage_url: @source_url,
      package: package(),
      docs: docs(),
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
      {:jason, "~> 1.4"},
      {:ex_doc, "~> 0.34", only: :dev, runtime: false}
    ]
  end

  defp description do
    "Phoenix LiveView & Channel integration for BeamJS interactive islands."
  end

  defp package do
    [
      licenses: ["ISC"],
      links: %{
        "GitHub" => @source_url,
        "Changelog" => "#{@source_url}/blob/master/libs/beam_js_phoenix/CHANGELOG.md"
      },
      files: ~w(lib mix.exs README.md LICENSE CHANGELOG.md)
    ]
  end

  defp docs do
    [
      main: "readme",
      extras: ["README.md", "CHANGELOG.md", "LICENSE"],
      source_url_pattern: fn path, line ->
        "#{@source_url}/blob/master/libs/beam_js_phoenix/#{path}#L#{line}"
      end
    ]
  end
end
