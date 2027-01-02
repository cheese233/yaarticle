defmodule Mix.Tasks.Pnpm.Install do
  @moduledoc """
  Installs the standalone `pnpm` executable under `_build/`.

      $ mix pnpm.install
      $ mix pnpm.install --if-missing

  By default, it installs `#{Pnpm.latest_version()}` (or the version configured
  under `config :pnpm, version: "..."`).

  ## Options

    * `--runtime-config` - load the runtime configuration before executing command
    * `--if-missing` - install only if the configured version is not already installed
  """

  @shortdoc "Installs the standalone pnpm binary"
  @compile {:no_warn_undefined, Mix}

  use Mix.Task

  @impl true
  def run(args) do
    valid_options = [runtime_config: :boolean, if_missing: :boolean]

    case OptionParser.parse_head!(args, strict: valid_options) do
      {opts, []} ->
        if opts[:runtime_config], do: Mix.Task.run("app.config")

        if opts[:if_missing] && latest_version?() do
          :ok
        else
          if function_exported?(Mix, :ensure_application!, 1) do
            Mix.ensure_application!(:inets)
            Mix.ensure_application!(:ssl)
          end

          Mix.Task.run("loadpaths")
          Pnpm.install()
        end

      {_, _} ->
        Mix.raise("""
        Invalid arguments to pnpm.install, expected one of:

            mix pnpm.install
            mix pnpm.install --runtime-config
            mix pnpm.install --if-missing
        """)
    end
  end

  defp latest_version? do
    version = Pnpm.configured_version()
    match?({:ok, ^version}, Pnpm.bin_version())
  end
end
