defmodule Mix.Tasks.Pnpm do
  @moduledoc """
  Invokes `pnpm` with the given profile and arguments.

  Usage:

      $ mix pnpm TASK_OPTIONS PROFILE PNPM_ARGS

  Example:

      $ mix pnpm build
      $ mix pnpm dev
      $ mix pnpm install

  If `pnpm` is not installed yet, it is automatically downloaded.

  ## Options

    * `--runtime-config` - load the runtime configuration before executing command
  """

  @shortdoc "Invokes pnpm with the profile and args"
  @compile {:no_warn_undefined, Mix}

  use Mix.Task

  @impl true
  def run(args) do
    switches = [runtime_config: :boolean]
    {opts, remaining_args} = OptionParser.parse_head!(args, switches: switches)

    if function_exported?(Mix, :ensure_application!, 1) do
      Mix.ensure_application!(:inets)
      Mix.ensure_application!(:ssl)
    end

    if opts[:runtime_config] do
      Mix.Task.run("app.config")
    else
      Mix.Task.run("loadpaths")
      Application.ensure_all_started(:pnpm)
    end

    Mix.Task.reenable("pnpm")
    install_and_run(remaining_args)
  end

  defp install_and_run([profile | args] = all) do
    case Pnpm.install_and_run(String.to_atom(profile), args) do
      0 -> :ok
      status -> Mix.raise("`mix pnpm #{Enum.join(all, " ")}` exited with #{status}")
    end
  end

  defp install_and_run([]) do
    Mix.raise("`mix pnpm` expects the profile as argument, e.g. `mix pnpm build`")
  end
end
