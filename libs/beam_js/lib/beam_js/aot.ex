defmodule BeamJS.AOT do
  @moduledoc """
  Pure Elixir `.beam` -> ESTree JS AST AOT compiler.
  Disassembles OTP 29 `.beam` binaries using Erlang's `:beam_disasm`, performs
  call-graph dead-function elimination (DCE), and emits a tree-shakeable
  ESTree `Program` AST with named imports for only the used runtime helpers
  and BIFs.
  """

  alias BeamJS.ESTree, as: E

  @runtime_helpers MapSet.new([
                     "NIL",
                     "BeamError",
                     "atom",
                     "beamMap",
                     "binary",
                     "binaryFromBase64",
                     "binaryFromString",
                     "bitstring",
                     "bsCreateBin",
                     "bsGetTail",
                     "bsMatchBytes",
                     "bsMatchEq",
                     "bsMatchString",
                     "bsReadBinary",
                     "bsReadFloat",
                     "bsReadInt",
                     "bsReadUtf8",
                     "bsReadUtf16",
                     "bsReadUtf32",
                     "bsSkipBits",
                     "bsStartMatch",
                     "compareTerm",
                     "cons",
                     "createVM",
                     "eq",
                     "eqExact",
                     "float",
                     "formatTerm",
                     "isAtom",
                     "isBinary",
                     "isBitstring",
                     "isBoolean",
                     "isCons",
                     "isFloat",
                     "isFun",
                     "isInteger",
                     "isList",
                     "isMap",
                     "isNil",
                     "isNumber",
                     "isPid",
                     "isPort",
                     "isRef",
                     "isTuple",
                     "makeFun",
                     "mapGet",
                     "mapHasKey",
                     "mapPut",
                     "runAsync",
                     "runMaybeAsync",
                     "runSync",
                     "tailCall",
                     "tailCall0",
                     "tailCall1",
                     "tailCall2",
                     "tailCall3",
                     "tailCall4",
                     "tailCall5",
                     "tailCall6",
                     "tailCall7",
                     "tailCall8",
                     "tailCallN",
                     "toNumber",
                     "tuple"
                   ])

  @core_bif_modules MapSet.new([
                      :erlang,
                      :beam_js_ffi,
                      :beam_js_kernel_access,
                      :beam_js_kernel_core,
                      :beam_js_kernel_inspect,
                      :beam_js_kernel_regex,
                      :beam_js_kernel_struct,
                      :beam_js_kernel_slice,
                      :beam_js_kernel_convert,
                      :beam_js_kernel_timeout,
                      :beam_js_kernel_exception,
                      :beam_js_kernel_membership,
                      :elixir_erl_pass,
                      Exception,
                      ArgumentError,
                      RuntimeError,
                      KeyError,
                      Access,
                      String.Chars,
                      List.Chars,
                      Collectable
                    ])

  # Exact registry of implemented stdlib {mod, fun, arity} JS NIFs.
  # Hybrid dispatch: calls matching this set (or @core_bif_modules) emit direct
  # static JS NIF imports even when `{mod, beam}` is also passed; any unimplemented
  # internal function on `mod` falls back seamlessly to compiling the `.beam` code.
  @stdlib_nif_exports MapSet.new([
                        # :maps
                        {:maps, :new, 0},
                        {:maps, :size, 1},
                        {:maps, :get, 2},
                        {:maps, :get, 3},
                        {:maps, :find, 2},
                        {:maps, :is_key, 2},
                        {:maps, :put, 3},
                        {:maps, :update, 3},
                        {:maps, :remove, 2},
                        {:maps, :take, 2},
                        {:maps, :keys, 1},
                        {:maps, :values, 1},
                        {:maps, :to_list, 1},
                        {:maps, :from_list, 1},
                        {:maps, :merge, 2},
                        # :lists
                        {:lists, :reverse, 1},
                        {:lists, :reverse, 2},
                        {:lists, :append, 1},
                        {:lists, :append, 2},
                        {:lists, :last, 1},
                        {:lists, :member, 2},
                        {:lists, :keyfind, 3},
                        {:lists, :keymember, 3},
                        {:lists, :keysearch, 3},
                        {:lists, :sort, 1},
                        {:lists, :flatten, 1},
                        {:lists, :map, 2},
                        {:lists, :filter, 2},
                        {:lists, :foldl, 3},
                        {:lists, :foldr, 3},
                        # :binary
                        {:binary, :part, 3},
                        {:binary, :compile_pattern, 1},
                        {:binary, :at, 2},
                        {:binary, :copy, 1},
                        {:binary, :copy, 2},
                        {:binary, :split, 2},
                        {:binary, :split, 3},
                        {:binary, :replace, 3},
                        {:binary, :replace, 4},
                        {:binary, :match, 2},
                        {:binary, :matches, 2},
                        # :string & String & :unicode
                        {:string, :trim, 1},
                        {:string, :trim, 2},
                        {:string, :trim, 3},
                        {:string, :lowercase, 1},
                        {:string, :uppercase, 1},
                        {:string, :titlecase, 1},
                        {:string, :casefold, 1},
                        {:string, :length, 1},
                        {:string, :slice, 2},
                        {:string, :slice, 3},
                        {:string, :split, 2},
                        {:string, :split, 3},
                        {:string, :replace, 3},
                        {:string, :replace, 4},
                        {:string, :find, 2},
                        {:string, :find, 3},
                        {:string, :is_empty, 1},
                        {:string, :equal, 2},
                        {:string, :equal, 3},
                        {:string, :next_grapheme, 1},
                        {String, :length, 1},
                        {String, :graphemes, 1},
                        {String, :codepoints, 1},
                        {String, :next_grapheme, 1},
                        {String, :first, 1},
                        {String, :last, 1},
                        {String, :at, 2},
                        {String, :slice, 2},
                        {String, :slice, 3},
                        {String, :split, 1},
                        {String, :split, 2},
                        {String, :split, 3},
                        {String, :split_at, 2},
                        {String, :replace, 3},
                        {String, :replace, 4},
                        {String, :replace_prefix, 3},
                        {String, :replace_suffix, 3},
                        {String, :trim, 1},
                        {String, :trim, 2},
                        {String, :trim_leading, 1},
                        {String, :trim_leading, 2},
                        {String, :trim_trailing, 1},
                        {String, :trim_trailing, 2},
                        {String, :pad_leading, 2},
                        {String, :pad_leading, 3},
                        {String, :pad_trailing, 2},
                        {String, :pad_trailing, 3},
                        {String, :upcase, 1},
                        {String, :upcase, 2},
                        {String, :downcase, 1},
                        {String, :downcase, 2},
                        {String, :capitalize, 1},
                        {String, :capitalize, 2},
                        {String, :reverse, 1},
                        {String, :contains?, 2},
                        {String, :starts_with?, 2},
                        {String, :ends_with?, 2},
                        {String, :duplicate, 2},
                        {String, :valid?, 1},
                        {String, :printable?, 1},
                        {String, :normalize, 2},
                        {String, :jaro_distance, 2},
                        {String, :to_integer, 1},
                        {String, :to_integer, 2},
                        {String, :to_float, 1},
                        {String, :to_atom, 1},
                        {String, :to_existing_atom, 1},
                        {String, :to_charlist, 1},
                        # :unicode
                        {:unicode, :characters_to_binary, 1},
                        {:unicode, :characters_to_binary, 2},
                        {:unicode, :characters_to_binary, 3},
                        {:unicode, :characters_to_list, 1},
                        {:unicode, :characters_to_list, 2},
                        # Base & :base64
                        {Base, :encode64, 1},
                        {Base, :encode64, 2},
                        {Base, :decode64, 1},
                        {Base, :decode64, 2},
                        {Base, :decode64!, 1},
                        {Base, :decode64!, 2},
                        {Base, :url_encode64, 1},
                        {Base, :url_encode64, 2},
                        {Base, :url_decode64, 1},
                        {Base, :url_decode64, 2},
                        {Base, :url_decode64!, 1},
                        {Base, :url_decode64!, 2},
                        {Base, :encode16, 1},
                        {Base, :encode16, 2},
                        {Base, :decode16, 1},
                        {Base, :decode16, 2},
                        {Base, :decode16!, 1},
                        {Base, :decode16!, 2},
                        {Base, :encode32, 1},
                        {Base, :encode32, 2},
                        {Base, :decode32, 1},
                        {Base, :decode32, 2},
                        {Base, :decode32!, 1},
                        {Base, :decode32!, 2},
                        {Base, :hex_encode32, 1},
                        {Base, :hex_encode32, 2},
                        {Base, :hex_decode32, 1},
                        {Base, :hex_decode32, 2},
                        {Base, :hex_decode32!, 1},
                        {Base, :hex_decode32!, 2},
                        {:base64, :encode, 1},
                        {:base64, :decode, 1},
                        {:base64, :mime_decode, 1},
                        {:base64, :encode_to_string, 1},
                        {:base64, :decode_to_string, 1},
                        # URI & :uri_string
                        {URI, :parse, 1},
                        {URI, :new, 1},
                        {URI, :new!, 1},
                        {URI, :to_string, 1},
                        {URI, :merge, 2},
                        {URI, :encode_query, 1},
                        {URI, :encode_query, 2},
                        {URI, :decode_query, 1},
                        {URI, :decode_query, 2},
                        {URI, :decode_query, 3},
                        {URI, :query_decoder, 1},
                        {URI, :encode, 1},
                        {URI, :encode, 2},
                        {URI, :decode, 1},
                        {URI, :encode_www_form, 1},
                        {URI, :decode_www_form, 1},
                        {URI, :default_port, 1},
                        {URI, :append_query, 2},
                        {URI, :append_path, 2},
                        {:uri_string, :parse, 1},
                        {:uri_string, :recompose, 1},
                        {:uri_string, :compose_query, 1},
                        {:uri_string, :dissect_query, 1},
                        {:uri_string, :normalize, 1},
                        # Date, Time, NaiveDateTime, DateTime, Duration, Calendar.ISO, :calendar
                        {Date, :utc_today, 0},
                        {Date, :new, 3},
                        {Date, :new, 4},
                        {Date, :new!, 3},
                        {Date, :new!, 4},
                        {Date, :from_iso8601, 1},
                        {Date, :from_iso8601, 2},
                        {Date, :from_iso8601!, 1},
                        {Date, :from_iso8601!, 2},
                        {Date, :to_iso8601, 1},
                        {Date, :to_string, 1},
                        {Date, :add, 2},
                        {Date, :diff, 2},
                        {Date, :compare, 2},
                        {Date, :before?, 2},
                        {Date, :after?, 2},
                        {Date, :day_of_week, 1},
                        {Date, :days_in_month, 1},
                        {Date, :leap_year?, 1},
                        {Date, :to_erl, 1},
                        {Date, :from_erl, 1},
                        {Date, :from_erl!, 1},
                        {Time, :utc_now, 0},
                        {Time, :new, 3},
                        {Time, :new, 4},
                        {Time, :new, 5},
                        {Time, :new!, 3},
                        {Time, :new!, 4},
                        {Time, :new!, 5},
                        {Time, :from_iso8601, 1},
                        {Time, :from_iso8601, 2},
                        {Time, :from_iso8601!, 1},
                        {Time, :from_iso8601!, 2},
                        {Time, :to_iso8601, 1},
                        {Time, :to_string, 1},
                        {Time, :add, 2},
                        {Time, :add, 3},
                        {Time, :diff, 2},
                        {Time, :diff, 3},
                        {Time, :compare, 2},
                        {Time, :before?, 2},
                        {Time, :after?, 2},
                        {Time, :to_erl, 1},
                        {Time, :from_erl, 1},
                        {Time, :from_erl!, 1},
                        {NaiveDateTime, :utc_now, 0},
                        {NaiveDateTime, :new, 6},
                        {NaiveDateTime, :new, 7},
                        {NaiveDateTime, :new, 8},
                        {NaiveDateTime, :new!, 6},
                        {NaiveDateTime, :new!, 7},
                        {NaiveDateTime, :new!, 8},
                        {NaiveDateTime, :from_iso8601, 1},
                        {NaiveDateTime, :from_iso8601, 2},
                        {NaiveDateTime, :from_iso8601!, 1},
                        {NaiveDateTime, :from_iso8601!, 2},
                        {NaiveDateTime, :to_iso8601, 1},
                        {NaiveDateTime, :to_string, 1},
                        {NaiveDateTime, :add, 2},
                        {NaiveDateTime, :add, 3},
                        {NaiveDateTime, :diff, 2},
                        {NaiveDateTime, :diff, 3},
                        {NaiveDateTime, :compare, 2},
                        {NaiveDateTime, :before?, 2},
                        {NaiveDateTime, :after?, 2},
                        {NaiveDateTime, :to_date, 1},
                        {NaiveDateTime, :to_time, 1},
                        {NaiveDateTime, :to_erl, 1},
                        {NaiveDateTime, :from_erl, 1},
                        {NaiveDateTime, :from_erl!, 1},
                        {DateTime, :utc_now, 0},
                        {DateTime, :now, 1},
                        {DateTime, :now, 2},
                        {DateTime, :new, 3},
                        {DateTime, :new, 4},
                        {DateTime, :new!, 3},
                        {DateTime, :new!, 4},
                        {DateTime, :from_iso8601, 1},
                        {DateTime, :from_iso8601, 2},
                        {DateTime, :to_iso8601, 1},
                        {DateTime, :to_string, 1},
                        {DateTime, :add, 2},
                        {DateTime, :add, 3},
                        {DateTime, :diff, 2},
                        {DateTime, :diff, 3},
                        {DateTime, :compare, 2},
                        {DateTime, :before?, 2},
                        {DateTime, :after?, 2},
                        {DateTime, :from_unix, 1},
                        {DateTime, :from_unix, 2},
                        {DateTime, :from_unix!, 1},
                        {DateTime, :from_unix!, 2},
                        {DateTime, :to_unix, 1},
                        {DateTime, :to_unix, 2},
                        {DateTime, :shift_zone, 2},
                        {DateTime, :shift_zone, 3},
                        {DateTime, :shift_zone!, 2},
                        {DateTime, :shift_zone!, 3},
                        {DateTime, :to_date, 1},
                        {DateTime, :to_time, 1},
                        {DateTime, :to_naive, 1},
                        {Duration, :new, 1},
                        {Duration, :new!, 1},
                        {Duration, :to_iso8601, 1},
                        {Calendar.ISO, :leap_year?, 1},
                        {Calendar.ISO, :days_in_month, 2},
                        {Calendar.ISO, :day_of_week, 3},
                        {Calendar.ISO, :valid_date?, 3},
                        {Calendar.ISO, :valid_time?, 4},
                        {:calendar, :universal_time, 0},
                        {:calendar, :local_time, 0},
                        {:calendar, :is_leap_year, 1},
                        {:calendar, :last_day_of_the_month, 2},
                        {:calendar, :day_of_the_week, 1},
                        {:calendar, :day_of_the_week, 3},
                        {:calendar, :valid_date, 1},
                        {:calendar, :valid_date, 3},
                        {:calendar, :date_to_gregorian_days, 1},
                        {:calendar, :date_to_gregorian_days, 3},
                        {:calendar, :gregorian_days_to_date, 1},
                        {:calendar, :datetime_to_gregorian_seconds, 1},
                        {:calendar, :gregorian_seconds_to_datetime, 1},
                        # :rand
                        {:rand, :uniform, 0},
                        {:rand, :uniform, 1},
                        {:rand, :uniform_real, 0},
                        {:rand, :bytes, 1},
                        {:rand, :seed, 1},
                        {:rand, :seed, 2},
                        {:rand, :normal, 0},
                        {:rand, :normal, 2},
                        {:rand, :shuffle, 1},
                        # :math (all 26 OTP 29 functions)
                        {:math, :acos, 1},
                        {:math, :acosh, 1},
                        {:math, :asin, 1},
                        {:math, :asinh, 1},
                        {:math, :atan, 1},
                        {:math, :atan2, 2},
                        {:math, :atanh, 1},
                        {:math, :ceil, 1},
                        {:math, :cos, 1},
                        {:math, :cosh, 1},
                        {:math, :erf, 1},
                        {:math, :erfc, 1},
                        {:math, :exp, 1},
                        {:math, :floor, 1},
                        {:math, :fmod, 2},
                        {:math, :log, 1},
                        {:math, :log2, 1},
                        {:math, :log10, 1},
                        {:math, :pi, 0},
                        {:math, :pow, 2},
                        {:math, :sin, 1},
                        {:math, :sinh, 1},
                        {:math, :sqrt, 1},
                        {:math, :tan, 1},
                        {:math, :tanh, 1},
                        {:math, :tau, 0},
                        # :json & JSON
                        {:json, :encode, 1},
                        {:json, :decode, 1},
                        {:json, :format, 1},
                        {:json, :format, 2},
                        {JSON, :encode!, 1},
                        {JSON, :encode!, 2},
                        {JSON, :encode_to_iodata!, 1},
                        {JSON, :encode_to_iodata!, 2},
                        {JSON, :decode, 1},
                        {JSON, :decode!, 1},
                        # :re & Regex
                        {:re, :compile, 1},
                        {:re, :compile, 2},
                        {:re, :run, 2},
                        {:re, :run, 3},
                        {:re, :replace, 3},
                        {:re, :replace, 4},
                        {:re, :split, 2},
                        {:re, :split, 3},
                        {Regex, :compile, 1},
                        {Regex, :compile, 2},
                        {Regex, :compile!, 1},
                        {Regex, :compile!, 2},
                        {Regex, :match?, 2},
                        {Regex, :run, 2},
                        {Regex, :run, 3},
                        {Regex, :scan, 2},
                        {Regex, :scan, 3},
                        {Regex, :replace, 3},
                        {Regex, :replace, 4},
                        {Regex, :split, 2},
                        {Regex, :split, 3},
                        {Regex, :named_captures, 2},
                        {Regex, :named_captures, 3},
                        {Regex, :source, 1},
                        {Regex, :opts, 1},
                        {Regex, :escape, 1},
                        # :ets
                        {:ets, :new, 2},
                        {:ets, :insert, 2},
                        {:ets, :insert_new, 2},
                        {:ets, :lookup, 2},
                        {:ets, :lookup_element, 3},
                        {:ets, :lookup_element, 4},
                        {:ets, :member, 2},
                        {:ets, :delete, 1},
                        {:ets, :delete, 2},
                        {:ets, :delete_object, 2},
                        {:ets, :delete_all_objects, 1},
                        {:ets, :tab2list, 1},
                        {:ets, :first, 1},
                        {:ets, :next, 2},
                        {:ets, :last, 1},
                        {:ets, :prev, 2},
                        {:ets, :update_counter, 3},
                        {:ets, :update_counter, 4},
                        {:ets, :update_element, 3},
                        {:ets, :take, 2},
                        {:ets, :info, 1},
                        {:ets, :info, 2},
                        {:ets, :whereis, 1},
                        {:ets, :all, 0},
                        # :persistent_term, :counters, :atomics
                        {:persistent_term, :get, 0},
                        {:persistent_term, :get, 1},
                        {:persistent_term, :get, 2},
                        {:persistent_term, :put, 2},
                        {:persistent_term, :erase, 1},
                        {:persistent_term, :info, 0},
                        {:counters, :new, 2},
                        {:counters, :get, 2},
                        {:counters, :add, 3},
                        {:counters, :sub, 3},
                        {:counters, :put, 3},
                        {:counters, :info, 1},
                        {:atomics, :new, 2},
                        {:atomics, :get, 2},
                        {:atomics, :put, 3},
                        {:atomics, :add, 3},
                        {:atomics, :add_get, 3},
                        {:atomics, :sub, 3},
                        {:atomics, :sub_get, 3},
                        {:atomics, :exchange, 3},
                        {:atomics, :compare_exchange, 4},
                        {:atomics, :info, 1},
                        # :zlib
                        {:zlib, :compress, 1},
                        {:zlib, :uncompress, 1},
                        {:zlib, :zip, 1},
                        {:zlib, :unzip, 1},
                        {:zlib, :gzip, 1},
                        {:zlib, :gunzip, 1},
                        # :os
                        {:os, :type, 0},
                        # Enum
                        {Enum, :reduce, 3},
                        {Enum, :map, 2},
                        {Enum, :each, 2},
                        {Enum, :to_list, 1},
                        {Enum, :reverse, 1},
                        {Enum, :reverse, 2},
                        {Enum, :take, 2},
                        {Enum, :at, 2},
                        {Enum, :at, 3},
                        {Enum, :random, 1},
                        {Enum, :slice, 2},
                        {Enum, :reject, 2},
                        {Enum, :with_index, 2},
                        {Enum, :join, 2},
                        {Enum, :into, 2},
                        {Enum, :into, 3},
                        # List
                        {List, :delete, 2},
                        {List, :flatten, 1},
                        {List, :to_string, 1},
                        {List, :wrap, 1}
                      ])

  @bif_name_map %{
    "+" => "add",
    "-" => "sub",
    "*" => "mul",
    "/" => "divf",
    "**" => "pow",
    "==" => "eq",
    "/=" => "ne",
    "=:=" => "eqx",
    "=/=" => "nex",
    "<" => "lt",
    "=<" => "le",
    ">" => "gt",
    ">=" => "ge",
    "++" => "append",
    "--" => "subtract",
    "!" => "bang",
    "&&&" => "band_op",
    "|||" => "bor_op",
    "^^^" => "bxor_op",
    "~~~" => "bnot_op",
    "<<<" => "bsl_op",
    ">>>" => "bsr_op"
  }

  @inline_float_bifs [:fadd, :fsub, :fmul, :fdiv, :fnegate]

  @always_async_modules MapSet.new([
                          :beam_js_ffi,
                          Code,
                          :beam_js_server
                        ])

  @always_async_bifs MapSet.new([
                       {:erlang, :yield, 0},
                       {:erlang, :hibernate, 0},
                       {:erlang, :hibernate, 3},
                       {:erlang, :delay_trap, 2}
                     ])

  @higher_order_bif_modules MapSet.new([
                              :beam_js_kernel_access,
                              Access
                            ])

  @higher_order_bifs MapSet.new([
                       {:erlang, :apply, 2},
                       {:lists, :map, 2},
                       {:lists, :filter, 2},
                       {:lists, :foldl, 3},
                       {:lists, :foldr, 3},
                       {Enum, :reduce, 3},
                       {Enum, :map, 2},
                       {Enum, :each, 2},
                       {Enum, :reject, 2},
                       {Enum, :with_index, 2},
                       {Enum, :into, 3},
                       {Regex, :replace, 3},
                       {Regex, :replace, 4},
                       {JSON, :encode!, 2},
                       {JSON, :encode_to_iodata!, 2}
                     ])

  @dynamic_dispatch_bifs MapSet.new([
                           {:erlang, :apply, 3},
                           {:beam_js_kernel_struct, :struct, 2},
                           {:beam_js_kernel_struct, :struct_bang, 2},
                           {:beam_js_kernel_exception, :build, 2},
                           {Exception, :message, 1},
                           {:elixir_erl_pass, :no_parens_remote, 2}
                         ])

  @positional_erlang_bifs MapSet.new([
                            # arithmetic.ts
                            {:+, 1},
                            {:-, 1},
                            {:+, 2},
                            {:-, 2},
                            {:*, 2},
                            {:/, 2},
                            {:div, 2},
                            {:rem, 2},
                            {:abs, 1},
                            {:band, 2},
                            {:bor, 2},
                            {:bxor, 2},
                            {:bsl, 2},
                            {:bsr, 2},
                            {:bnot, 1},
                            {:float, 1},
                            {:trunc, 1},
                            {:round, 1},
                            {:floor, 1},
                            {:ceil, 1},
                            {:max, 2},
                            {:min, 2},
                            # compare.ts
                            {:==, 2},
                            {:"/=", 2},
                            {:"=:=", 2},
                            {:"=/=", 2},
                            {:<, 2},
                            {:"=<", 2},
                            {:>, 2},
                            {:>=, 2},
                            {:not, 1},
                            {:and, 2},
                            {:or, 2},
                            {:xor, 2},
                            # guards.ts
                            {:is_atom, 1},
                            {:is_boolean, 1},
                            {:is_integer, 1},
                            {:is_integer, 3},
                            {:is_float, 1},
                            {:is_number, 1},
                            {:is_tuple, 1},
                            {:is_list, 1},
                            {:is_binary, 1},
                            {:is_bitstring, 1},
                            {:is_map, 1},
                            {:is_map_key, 2},
                            {:is_pid, 1},
                            {:is_port, 1},
                            {:is_reference, 1},
                            {:is_function, 1},
                            {:is_function, 2},
                            {:is_record, 1},
                            {:is_record, 2},
                            {:is_record, 3},
                            # collections.ts
                            {:hd, 1},
                            {:tl, 1},
                            {:length, 1},
                            {:++, 2},
                            {:--, 2},
                            {:tuple_size, 1},
                            {:size, 1},
                            {:element, 2},
                            {:setelement, 3},
                            {:append_element, 2},
                            {:insert_element, 3},
                            {:delete_element, 2},
                            {:make_tuple, 2},
                            {:make_tuple, 3},
                            {:list_to_tuple, 1},
                            {:tuple_to_list, 1},
                            {:map_size, 1},
                            {:map_get, 2},
                            # binary.ts
                            {:byte_size, 1},
                            {:bit_size, 1},
                            {:binary_part, 2},
                            {:binary_part, 3},
                            {:split_binary, 2},
                            {:iolist_size, 1},
                            {:iolist_to_binary, 1},
                            {:iolist_to_iovec, 1},
                            {:list_to_binary, 1},
                            {:list_to_bitstring, 1},
                            {:binary_to_list, 1},
                            {:binary_to_list, 3},
                            {:bitstring_to_list, 1}
                          ])

  @doc """
  Compiles a list of `{module_atom, beam_binary}` tuples into a tree-shakeable
  ESTree `Program` AST map.

  Options:
    * `:runtime_import` - import specifier for the runtime (default: `"@beam-vm/runtime"`)
    * `:entry` - optional `{module, fun, arity}` tuple exported as `start(vm?, args?)`
    * `:tree_shake` - enable call-graph dead-function elimination from `:entry` (default: `true`)
  """
  def compile_modules(modules, opts \\ []) do
    runtime_import = Keyword.get(opts, :runtime_import, "@beam-vm/runtime")
    entry = Keyword.get(opts, :entry)
    tree_shake = Keyword.get(opts, :tree_shake, true)

    disassembled_with_exports =
      Enum.map(modules, fn {_mod, beam_bin} ->
        {:beam_file, mod_atom, exports, _attrs, _compile_info, functions} =
          :beam_disasm.file(beam_bin)

        filtered =
          Enum.reject(functions, fn {:function, name, _arity, _entry, _insns} ->
            name in [:__info__, :module_info, :"-inlined-__info__/1-"]
          end)

        export_keys =
          exports
          |> Enum.reject(fn {name, _arity, _label} -> name in [:__info__, :module_info] end)
          |> Enum.map(fn {name, arity, _label} -> "#{name}/#{arity}" end)

        {mod_atom, filtered, export_keys}
      end)

    exports_map =
      Map.new(disassembled_with_exports, fn {mod_atom, _fns, exp_keys} -> {mod_atom, exp_keys} end)

    disassembled =
      Enum.map(disassembled_with_exports, fn {mod_atom, fns, _exp_keys} -> {mod_atom, fns} end)

    {kept_modules, used_bifs} =
      if tree_shake and entry != nil do
        prune_unreachable(disassembled, entry)
      else
        bifs = collect_all_bifs(disassembled)
        {disassembled, bifs}
      end

    bif_reg_stmts =
      used_bifs
      |> Enum.sort()
      |> Enum.map(fn {mod, fun, arity} ->
        export_name = bif_export_name(mod, fun, arity)

        E.expr_stmt(
          E.call(E.member(E.id("vm"), "registerBif"), [
            E.lit(Atom.to_string(mod)),
            E.lit(Atom.to_string(fun)),
            E.lit(arity),
            E.id(export_name)
          ])
        )
      end)

    Process.put(:beam_js_aot_lits, {%{}, []})

    try do
      non_empty_modules = Enum.reject(kept_modules, fn {_mod, fns} -> fns == [] end)
      fn_name_map = build_fn_name_map(non_empty_modules)
      async_set = compute_async_set(non_empty_modules, fn_name_map)
      leaf_sync_set = compute_leaf_sync_set(non_empty_modules, async_set)
      may_tail_call_set = compute_may_tail_call_set(non_empty_modules, leaf_sync_set)

      compile_env = %{
        fn_name_map: fn_name_map,
        async_set: async_set,
        leaf_sync_set: leaf_sync_set,
        may_tail_call_set: may_tail_call_set
      }

      {top_fn_decls_nested, mod_reg_stmts} =
        non_empty_modules
        |> Enum.map(fn {mod_atom, fns} ->
          compile_disassembled_module(
            mod_atom,
            fns,
            Map.get(exports_map, mod_atom, []),
            compile_env
          )
        end)
        |> Enum.unzip()

      top_fn_decls = List.flatten(top_fn_decls_nested)

      {_lit_map, rev_lit_decls} = Process.get(:beam_js_aot_lits)
      lit_decls = Enum.reverse(rev_lit_decls)

      register_fn =
        E.export_named(
          E.fn_decl(
            "registerAll",
            [E.id("vm")],
            mod_reg_stmts ++ bif_reg_stmts ++ [E.return_stmt(E.id("vm"))],
            false
          )
        )

      entry_exports =
        case entry do
          {mod, fun, _arity} ->
            [
              E.export_named(
                E.fn_decl(
                  "start",
                  [
                    E.assign_pattern(E.id("vm"), E.call(E.id("createVM"), [])),
                    E.assign_pattern(E.id("args"), E.array([]))
                  ],
                  [
                    E.expr_stmt(E.call(E.id("registerAll"), [E.id("vm")])),
                    E.return_stmt(
                      E.call(
                        E.member(E.id("vm"), "run"),
                        [E.lit(Atom.to_string(mod)), E.lit(Atom.to_string(fun)), E.id("args")]
                      )
                    )
                  ],
                  true
                )
              )
            ]

          nil ->
            []
        end

      body_nodes = lit_decls ++ top_fn_decls ++ [register_fn | entry_exports]

      used_helpers =
        body_nodes
        |> collect_referenced_helpers()
        |> MapSet.to_list()

      used_bif_names =
        Enum.map(used_bifs, fn {mod, fun, arity} -> bif_export_name(mod, fun, arity) end)

      import_names =
        (used_helpers ++ used_bif_names)
        |> Enum.uniq()
        |> Enum.sort()

      imports =
        case import_names do
          [] -> []
          names -> [E.import_named(names, runtime_import)]
        end

      E.program(imports ++ body_nodes)
    after
      Process.delete(:beam_js_aot_lits)
    end
  end

  # ---- Call-graph DCE & BIF collection ----

  defp prune_unreachable(disassembled, root_mfa) do
    fn_index =
      for {mod, fns} <- disassembled,
          {:function, name, arity, _entry, insns} <- fns,
          into: %{} do
        {{mod, name, arity}, insns}
      end

    # Include any __struct__/0,1 or exception/1 defined on user modules if referenced via atoms
    {reachable, bifs} = bfs_reachable([root_mfa], fn_index, MapSet.new(), MapSet.new())

    kept =
      Enum.map(disassembled, fn {mod, fns} ->
        kept_fns =
          Enum.filter(fns, fn {:function, name, arity, _entry, _insns} ->
            MapSet.member?(reachable, {mod, name, arity})
          end)

        {mod, kept_fns}
      end)

    {kept, MapSet.to_list(bifs)}
  end

  defp bfs_reachable([], _fn_index, visited, bifs), do: {visited, bifs}

  defp bfs_reachable([mfa | rest], fn_index, visited, bifs) do
    if MapSet.member?(visited, mfa) do
      bfs_reachable(rest, fn_index, visited, bifs)
    else
      visited = MapSet.put(visited, mfa)

      case Map.get(fn_index, mfa) do
        nil ->
          bfs_reachable(rest, fn_index, visited, bifs)

        insns ->
          {called_mfas, called_bifs} = scan_insns_deps(insns, fn_index)
          bifs = Enum.reduce(called_bifs, bifs, &MapSet.put(&2, &1))
          bfs_reachable(called_mfas ++ rest, fn_index, visited, bifs)
      end
    end
  end

  defp collect_all_bifs(disassembled) do
    fn_index =
      for {mod, fns} <- disassembled,
          {:function, name, arity, _entry, insns} <- fns,
          into: %{} do
        {{mod, name, arity}, insns}
      end

    disassembled
    |> Enum.flat_map(fn {_mod, fns} ->
      Enum.flat_map(fns, fn {:function, _name, _arity, _entry, insns} ->
        {_mfas, bifs} = scan_insns_deps(insns, fn_index)
        bifs
      end)
    end)
    |> Enum.uniq()
  end

  defp scan_insns_deps(insns, fn_index) do
    {mfas, bifs} =
      Enum.reduce(insns, {[], []}, fn insn, {mfas, bifs} ->
        {mfas, bifs} = scan_literal_deps(insn, fn_index, mfas, bifs)

        case insn do
          {:call, _, mfa} ->
            {[mfa | mfas], bifs}

          {:call_only, _, mfa} ->
            {[mfa | mfas], bifs}

          {:call_last, _, mfa, _} ->
            {[mfa | mfas], bifs}

          {:make_fun3, mfa, _, _, _, _} ->
            {[mfa | mfas], bifs}

          {:call_ext, _, {:extfunc, mod, fun, arity}} ->
            add_ext_dep({mod, fun, arity}, mfas, bifs)

          {:call_ext_only, _, {:extfunc, mod, fun, arity}} ->
            add_ext_dep({mod, fun, arity}, mfas, bifs)

          {:call_ext_last, _, {:extfunc, mod, fun, arity}, _} ->
            add_ext_dep({mod, fun, arity}, mfas, bifs)

          {:bif, name, _, args, _} when name not in @inline_float_bifs ->
            {mfas, [{:erlang, name, length(args)} | bifs]}

          {:gc_bif, name, _, _, args, _} when name not in @inline_float_bifs ->
            {mfas, [{:erlang, name, length(args)} | bifs]}

          :send ->
            {mfas, [{:erlang, :send, 2} | bifs]}

          _ ->
            {mfas, bifs}
        end
      end)

    # If a function references module atom `Kernel` dynamically (e.g. `apply(Kernel, :div, ...)`
    # or `function_exported?(Kernel, :+, 2)`), retain matching referenced `BeamJS.Kernel` exports.
    atoms = collect_insn_atoms(insns, MapSet.new())

    mfas =
      if MapSet.member?(atoms, Kernel) do
        extra =
          for {{BeamJS.Kernel, f, a}, _} <- fn_index,
              MapSet.member?(atoms, f) do
            {BeamJS.Kernel, f, a}
          end

        extra ++ mfas
      else
        mfas
      end

    {mfas, bifs}
  end

  defp collect_insn_atoms({:atom, a}, acc) when is_atom(a), do: MapSet.put(acc, a)
  defp collect_insn_atoms({:literal, a}, acc) when is_atom(a), do: MapSet.put(acc, a)

  defp collect_insn_atoms(t, acc) when is_tuple(t) do
    t |> Tuple.to_list() |> Enum.reduce(acc, &collect_insn_atoms/2)
  end

  defp collect_insn_atoms([h | t], acc) do
    acc = collect_insn_atoms(h, acc)
    collect_insn_atoms(t, acc)
  end

  defp collect_insn_atoms(_, acc), do: acc

  # Scan literals for captured external functions (&Mod.fun/arity) and struct/exception module atoms
  defp scan_literal_deps({:literal, fun}, _fn_index, mfas, bifs) when is_function(fun) do
    info = Function.info(fun)

    if info[:type] == :external do
      target_mod = if info[:module] == Kernel, do: BeamJS.Kernel, else: info[:module]
      add_ext_dep({target_mod, info[:name], info[:arity]}, mfas, bifs)
    else
      {mfas, bifs}
    end
  end

  defp scan_literal_deps({:literal, mod}, fn_index, mfas, bifs) when is_atom(mod) do
    scan_literal_deps({:atom, mod}, fn_index, mfas, bifs)
  end

  defp scan_literal_deps({:atom, mod}, fn_index, mfas, bifs) when is_atom(mod) do
    target_mod = if mod == Kernel, do: BeamJS.Kernel, else: mod

    # Keep __struct__/0,1, exception/1, and message/1 on user modules referenced by atom
    extra =
      [{target_mod, :__struct__, 0}, {target_mod, :__struct__, 1}, {target_mod, :exception, 1}, {target_mod, :message, 1}]
      |> Enum.filter(&Map.has_key?(fn_index, &1))

    {extra ++ mfas, bifs}
  end

  defp scan_literal_deps(map, fn_index, mfas, bifs) when is_map(map) do
    map
    |> Map.to_list()
    |> Enum.reduce({mfas, bifs}, fn {k, v}, {m, b} ->
      {m, b} =
        if is_atom(k),
          do: scan_literal_deps({:atom, k}, fn_index, m, b),
          else: scan_literal_deps(k, fn_index, m, b)

      if is_atom(v),
        do: scan_literal_deps({:atom, v}, fn_index, m, b),
        else: scan_literal_deps(v, fn_index, m, b)
    end)
  end

  defp scan_literal_deps(tuple, fn_index, mfas, bifs) when is_tuple(tuple) do
    tuple
    |> Tuple.to_list()
    |> Enum.reduce({mfas, bifs}, fn el, {m, b} -> scan_literal_deps(el, fn_index, m, b) end)
  end

  defp scan_literal_deps([h | t], fn_index, mfas, bifs) do
    {mfas, bifs} = scan_literal_deps(h, fn_index, mfas, bifs)
    scan_literal_deps(t, fn_index, mfas, bifs)
  end

  defp scan_literal_deps(_, _fn_index, mfas, bifs), do: {mfas, bifs}

  defp nif_implemented?({mod, _fun, _arity} = mfa) do
    MapSet.member?(@core_bif_modules, mod) or MapSet.member?(@stdlib_nif_exports, mfa)
  end

  defp add_ext_dep({Kernel, fun, arity}, mfas, bifs) do
    {[{BeamJS.Kernel, fun, arity} | mfas], bifs}
  end

  defp add_ext_dep(mfa, mfas, bifs) do
    if nif_implemented?(mfa) do
      {mfas, [mfa | bifs]}
    else
      {[mfa | mfas], bifs}
    end
  end

  defp bif_export_name(mod, fun, arity) do
    mod_str = mod |> Atom.to_string() |> String.replace(".", "_")
    fun_str = Atom.to_string(fun)

    encoded =
      case Map.get(@bif_name_map, fun_str) do
        nil ->
          fun_str
          |> String.replace("?", "_q")
          |> String.replace("!", "_bang")
          |> String.replace(~r/[^a-zA-Z0-9_]/, "_")

        mapped ->
          mapped
      end

    "bif_#{mod_str}_#{encoded}_#{arity}"
  end

  defp positional_erlang_name(fun, arity) do
    fun_str = Atom.to_string(fun)
    encoded = Map.get(@bif_name_map, fun_str, fun_str)
    "p_erlang_#{encoded}_#{arity}"
  end

  defp collect_referenced_helpers(ast) do
    walk_ast_ids(ast, MapSet.new())
  end

  defp walk_ast_ids(%{type: "Identifier", name: name}, acc) do
    if MapSet.member?(@runtime_helpers, name) or String.starts_with?(name, "p_erlang_"),
      do: MapSet.put(acc, name),
      else: acc
  end

  defp walk_ast_ids(%{type: "MemberExpression", object: obj, computed: false}, acc) do
    walk_ast_ids(obj, acc)
  end

  defp walk_ast_ids(%{type: "Property", value: val, computed: false}, acc) do
    walk_ast_ids(val, acc)
  end

  defp walk_ast_ids(map, acc) when is_map(map) do
    Enum.reduce(map, acc, fn {_k, v}, inner -> walk_ast_ids(v, inner) end)
  end

  defp walk_ast_ids(list, acc) when is_list(list) do
    Enum.reduce(list, acc, &walk_ast_ids/2)
  end

  defp walk_ast_ids(_, acc), do: acc

  # ---- Module & function emission ----

  defp build_fn_name_map(kept_modules) do
    {map, _used} =
      for {mod, fns} <- kept_modules,
          {:function, fun, arity, _entry, _insns} <- fns,
          reduce: {%{}, MapSet.new()} do
        {acc, used} ->
          base =
            "_F_#{sanitize_js_id(Atom.to_string(mod))}_#{sanitize_js_id(Atom.to_string(fun))}_#{arity}"

          name = unique_js_name(base, used, 1)
          {Map.put(acc, {mod, fun, arity}, name), MapSet.put(used, name)}
      end

    map
  end

  defp sanitize_js_id(str), do: String.replace(str, ~r/[^a-zA-Z0-9_]/, "_")

  defp unique_js_name(name, used, n) do
    if MapSet.member?(used, name) do
      unique_js_name("#{name}_#{n}", used, n + 1)
    else
      name
    end
  end

  # ---- Call-graph async coloring & leaf/tail-call analysis ----

  defp always_async_mfa?({mod, _fun, _arity} = mfa) do
    MapSet.member?(@always_async_modules, mod) or MapSet.member?(@always_async_bifs, mfa)
  end

  defp higher_order_bif?({mod, _fun, _arity} = mfa) do
    MapSet.member?(@higher_order_bif_modules, mod) or MapSet.member?(@higher_order_bifs, mfa)
  end

  defp dynamic_dispatch_bif?(mfa) do
    MapSet.member?(@dynamic_dispatch_bifs, mfa)
  end

  defp maybe_async_bif?(mfa) do
    higher_order_bif?(mfa) or dynamic_dispatch_bif?(mfa)
  end

  defp resolve_ext_mod(Kernel), do: BeamJS.Kernel
  defp resolve_ext_mod(mod), do: mod

  defp compute_async_set(modules, fn_name_map) do
    init_state = %{
      seeds: MapSet.new(),
      rev_edges: %{},
      closure_targets: MapSet.new(),
      closure_callers: MapSet.new(),
      dynamic_callers: MapSet.new(),
      has_async_mod_atom: false
    }

    st =
      for {mod, fns} <- modules,
          {:function, fun, arity, _entry, insns} <- fns,
          reduce: init_state do
        acc ->
          caller = {mod, fun, arity}

          Enum.reduce(insns, acc, fn insn, inner ->
            inner = collect_closure_targets(insn, inner)
            inner = check_async_mod_atoms(insn, inner)
            classify_insn_for_graph(insn, caller, fn_name_map, inner)
          end)
      end

    fixed_point_async(
      propagate_async(MapSet.to_list(st.seeds), st.rev_edges, st.seeds),
      st
    )
  end

  defp fixed_point_async(async_set, st) do
    before_size = MapSet.size(async_set)

    async_set =
      if Enum.any?(st.closure_targets, fn t ->
           MapSet.member?(async_set, t) or always_async_mfa?(t)
         end) do
        MapSet.union(async_set, st.closure_callers)
      else
        async_set
      end

    async_set =
      if MapSet.size(async_set) > 0 or st.has_async_mod_atom do
        MapSet.union(async_set, st.dynamic_callers)
      else
        async_set
      end

    if MapSet.size(async_set) > before_size do
      async_set = propagate_async(MapSet.to_list(async_set), st.rev_edges, async_set)
      fixed_point_async(async_set, st)
    else
      async_set
    end
  end

  defp collect_closure_targets({:make_fun3, {m, f, a}, _, _, _, _}, st) do
    %{st | closure_targets: MapSet.put(st.closure_targets, {m, f, a})}
  end

  defp collect_closure_targets({:literal, term}, st) do
    %{st | closure_targets: collect_term_funs(term, st.closure_targets)}
  end

  defp collect_closure_targets(t, st) when is_tuple(t) do
    t |> Tuple.to_list() |> Enum.reduce(st, &collect_closure_targets/2)
  end

  defp collect_closure_targets([h | t], st) do
    collect_closure_targets(t, collect_closure_targets(h, st))
  end

  defp collect_closure_targets(_, st), do: st

  defp collect_term_funs(fun, acc) when is_function(fun) do
    info = Function.info(fun)

    if info[:type] == :external do
      MapSet.put(acc, {resolve_ext_mod(info[:module]), info[:name], info[:arity]})
    else
      acc
    end
  end

  defp collect_term_funs(t, acc) when is_tuple(t) do
    t |> Tuple.to_list() |> Enum.reduce(acc, &collect_term_funs/2)
  end

  defp collect_term_funs([h | t], acc) do
    collect_term_funs(t, collect_term_funs(h, acc))
  end

  defp collect_term_funs(m, acc) when is_map(m) do
    m
    |> Map.to_list()
    |> Enum.reduce(acc, fn {k, v}, inner -> collect_term_funs(v, collect_term_funs(k, inner)) end)
  end

  defp collect_term_funs(_, acc), do: acc

  defp check_async_mod_atoms(_insn, %{has_async_mod_atom: true} = st), do: st

  defp check_async_mod_atoms(insn, st) do
    atoms = collect_insn_atoms(insn, MapSet.new())

    if MapSet.member?(atoms, Code) or MapSet.member?(atoms, :beam_js_server) or
         MapSet.member?(atoms, :beam_js_ffi) do
      %{st | has_async_mod_atom: true}
    else
      st
    end
  end

  defp classify_insn_for_graph({:wait, _}, caller, _fn_name_map, st),
    do: %{st | seeds: MapSet.put(st.seeds, caller)}

  defp classify_insn_for_graph({:wait_timeout, _, _}, caller, _fn_name_map, st),
    do: %{st | seeds: MapSet.put(st.seeds, caller)}

  defp classify_insn_for_graph({:call_fun, _}, caller, _fn_name_map, st),
    do: %{st | closure_callers: MapSet.put(st.closure_callers, caller)}

  defp classify_insn_for_graph({:call_fun2, _, _, _}, caller, _fn_name_map, st),
    do: %{st | closure_callers: MapSet.put(st.closure_callers, caller)}

  defp classify_insn_for_graph({:apply, _}, caller, _fn_name_map, st),
    do: %{st | dynamic_callers: MapSet.put(st.dynamic_callers, caller)}

  defp classify_insn_for_graph({:apply_last, _, _}, caller, _fn_name_map, st),
    do: %{st | dynamic_callers: MapSet.put(st.dynamic_callers, caller)}

  defp classify_insn_for_graph({:bif, name, _, args, _}, caller, _fn_name_map, st)
       when name not in @inline_float_bifs do
    classify_bif_for_graph({:erlang, name, length(args)}, caller, st)
  end

  defp classify_insn_for_graph({:gc_bif, name, _, _, args, _}, caller, _fn_name_map, st)
       when name not in @inline_float_bifs do
    classify_bif_for_graph({:erlang, name, length(args)}, caller, st)
  end

  defp classify_insn_for_graph({op, arity, {t_mod, t_fun, _}}, caller, fn_name_map, st)
       when op in [:call, :call_only] do
    add_graph_call({t_mod, t_fun, arity}, caller, fn_name_map, st)
  end

  defp classify_insn_for_graph({:call_last, arity, {t_mod, t_fun, _}, _}, caller, fn_name_map, st) do
    add_graph_call({t_mod, t_fun, arity}, caller, fn_name_map, st)
  end

  defp classify_insn_for_graph({op, arity, {:extfunc, mod, fun, _}}, caller, fn_name_map, st)
       when op in [:call_ext, :call_ext_only] do
    classify_ext_for_graph(mod, fun, arity, caller, fn_name_map, st)
  end

  defp classify_insn_for_graph(
         {:call_ext_last, arity, {:extfunc, mod, fun, _}, _},
         caller,
         fn_name_map,
         st
       ) do
    classify_ext_for_graph(mod, fun, arity, caller, fn_name_map, st)
  end

  defp classify_insn_for_graph(_, _caller, _fn_name_map, st), do: st

  defp classify_bif_for_graph(mfa, caller, st) do
    cond do
      always_async_mfa?(mfa) ->
        %{st | seeds: MapSet.put(st.seeds, caller)}

      higher_order_bif?(mfa) ->
        %{st | closure_callers: MapSet.put(st.closure_callers, caller)}

      dynamic_dispatch_bif?(mfa) ->
        %{st | dynamic_callers: MapSet.put(st.dynamic_callers, caller)}

      true ->
        st
    end
  end

  defp add_graph_call(target, caller, fn_name_map, st) do
    if Map.has_key?(fn_name_map, target) do
      %{st | rev_edges: Map.update(st.rev_edges, target, [caller], &[caller | &1])}
    else
      st
    end
  end

  defp classify_ext_for_graph(mod, fun, arity, caller, fn_name_map, st) do
    resolved = resolve_ext_mod(mod)
    target = {resolved, fun, arity}

    cond do
      always_async_mfa?(target) ->
        %{st | seeds: MapSet.put(st.seeds, caller)}

      nif_implemented?(target) ->
        classify_bif_for_graph(target, caller, st)

      Map.has_key?(fn_name_map, target) ->
        %{st | rev_edges: Map.update(st.rev_edges, target, [caller], &[caller | &1])}

      true ->
        # Unresolved external outside always-async modules (e.g. cold IO.warn/1) does NOT seed async
        st
    end
  end

  defp propagate_async([], _rev_edges, visited), do: visited

  defp propagate_async([mfa | rest], rev_edges, visited) do
    callers = Map.get(rev_edges, mfa, [])

    {new_visited, new_queue} =
      Enum.reduce(callers, {visited, rest}, fn caller, {v, q} ->
        if MapSet.member?(v, caller) do
          {v, q}
        else
          {MapSet.put(v, caller), [caller | q]}
        end
      end)

    propagate_async(new_queue, rev_edges, new_visited)
  end

  defp compute_leaf_sync_set(modules, async_set) do
    for {mod, fns} <- modules,
        {:function, fun, arity, _entry, insns} <- fns,
        mfa = {mod, fun, arity},
        not MapSet.member?(async_set, mfa),
        leaf_sync_insns?(insns, mfa),
        into: MapSet.new() do
      mfa
    end
  end

  defp leaf_sync_insns?(insns, cur_mfa) do
    Enum.all?(insns, fn
      {:call, _, _} ->
        false

      {:call_only, arity, {t_mod, t_fun, _}} ->
        {t_mod, t_fun, arity} == cur_mfa

      {:call_last, arity, {t_mod, t_fun, _}, _} ->
        {t_mod, t_fun, arity} == cur_mfa

      {:call_ext, arity, {:extfunc, mod, fun, _}} ->
        nif_implemented?({resolve_ext_mod(mod), fun, arity})

      {:call_ext_only, arity, {:extfunc, mod, fun, _}} ->
        nif_implemented?({resolve_ext_mod(mod), fun, arity})

      {:call_ext_last, arity, {:extfunc, mod, fun, _}, _} ->
        nif_implemented?({resolve_ext_mod(mod), fun, arity})

      {:call_fun, _} ->
        false

      {:call_fun2, _, _, _} ->
        false

      {:apply, _} ->
        false

      {:apply_last, _, _} ->
        false

      _ ->
        true
    end)
  end

  defp compute_may_tail_call_set(modules, leaf_sync_set) do
    for {mod, fns} <- modules,
        {:function, fun, arity, _entry, insns} <- fns,
        mfa = {mod, fun, arity},
        emits_tail_call?(insns, mfa, leaf_sync_set),
        into: MapSet.new() do
      mfa
    end
  end

  defp emits_tail_call?(insns, cur_mfa, leaf_sync_set) do
    Enum.any?(insns, fn
      {:apply_last, _, _} ->
        true

      {:call_only, arity, {t_mod, t_fun, _}} ->
        target = {t_mod, t_fun, arity}
        target != cur_mfa and not MapSet.member?(leaf_sync_set, target)

      {:call_last, arity, {t_mod, t_fun, _}, _} ->
        target = {t_mod, t_fun, arity}
        target != cur_mfa and not MapSet.member?(leaf_sync_set, target)

      {:call_ext_only, arity, {:extfunc, mod, fun, _}} ->
        resolved = resolve_ext_mod(mod)
        not nif_implemented?({resolved, fun, arity}) and
          not MapSet.member?(leaf_sync_set, {resolved, fun, arity})

      {:call_ext_last, arity, {:extfunc, mod, fun, _}, _} ->
        resolved = resolve_ext_mod(mod)
        not nif_implemented?({resolved, fun, arity}) and
          not MapSet.member?(leaf_sync_set, {resolved, fun, arity})

      _ ->
        false
    end)
  end

  defp compile_disassembled_module(mod_atom, functions, export_keys, compile_env) do
    mod_name = Atom.to_string(mod_atom)

    kept_keys =
      MapSet.new(functions, fn {:function, name, arity, _entry, _insns} ->
        "#{name}/#{arity}"
      end)

    filtered_exports = Enum.filter(export_keys, &MapSet.member?(kept_keys, &1))

    {fn_decls, fn_props} =
      functions
      |> Enum.map(fn {:function, name, arity, entry_label, insns} ->
        js_name = Map.fetch!(compile_env.fn_name_map, {mod_atom, name, arity})
        decl = compile_function_decl(js_name, mod_atom, name, arity, entry_label, insns, compile_env)
        prop = compile_module_adapter_prop(Atom.to_string(name), arity, js_name)
        {decl, prop}
      end)
      |> Enum.unzip()

    reg_stmt =
      E.expr_stmt(
        E.call(
          E.member(E.id("vm"), "registerModule"),
          [E.lit(mod_name), E.object(fn_props), E.array(Enum.map(filtered_exports, &E.lit/1))]
        )
      )

    {fn_decls, reg_stmt}
  end

  defp compile_module_adapter_prop(fun_name, arity, js_name) do
    key = "#{fun_name}/#{arity}"

    {params, call_args} =
      if arity == 0 do
        {[E.id("vm"), E.id("proc")], [E.id("vm"), E.id("proc")]}
      else
        unpacked = Enum.map(0..(arity - 1)//1, fn i -> E.index(E.id("args"), E.lit(i)) end)
        {[E.id("vm"), E.id("proc"), E.id("args")], [E.id("vm"), E.id("proc") | unpacked]}
      end

    adapter =
      E.arrow_fn(
        params,
        [E.return_stmt(E.call(E.id(js_name), call_args))],
        false
      )

    E.prop(E.lit(key), adapter)
  end

  defp compile_function_decl(js_name, mod_atom, fun_atom, arity, entry_label, insns, compile_env) do
    mod_name = Atom.to_string(mod_atom)
    fun_name = Atom.to_string(fun_atom)
    blocks = split_into_label_blocks(insns)
    has_try = has_try_insns?(insns)
    {max_x, max_y, max_fr} = scan_max_regs(insns, arity, has_try)
    is_async = MapSet.member?(compile_env.async_set, {mod_atom, fun_atom, arity})

    ctx = %{
      mod_atom: mod_atom,
      mod_name: mod_name,
      fun_atom: fun_atom,
      fun_name: fun_name,
      arity: arity,
      entry_label: entry_label,
      max_y: max_y,
      is_async: is_async,
      fn_name_map: compile_env.fn_name_map,
      async_set: compile_env.async_set,
      leaf_sync_set: compile_env.leaf_sync_set,
      may_tail_call_set: compile_env.may_tail_call_set
    }

    cases =
      Enum.map(blocks, fn {label, block_insns} ->
        {stmts, _loc} =
          Enum.reduce(block_insns, {[], nil}, fn
            {:line, line_info}, {acc, cur_loc} ->
              {acc, parse_line_loc(line_info) || cur_loc}

            {:executable_line, _, _}, {acc, cur_loc} ->
              {acc, cur_loc}

            {:debug_line, _, _, _, _}, {acc, cur_loc} ->
              {acc, cur_loc}

            insn, {acc, cur_loc} ->
              emitted =
                emit_insn(insn, ctx)
                |> Enum.map(&attach_loc(&1, cur_loc))

              {acc ++ emitted, cur_loc}
          end)

        E.switch_case(E.lit(label), stmts)
      end)

    default_case =
      E.switch_case(nil, [
        E.throw_stmt(
          E.new_expr(E.id("Error"), [
            E.binary(
              "+",
              E.binary("+", E.lit("Invalid BEAM label "), E.id("pc")),
              E.lit(" in #{mod_name}.#{fun_name}/#{arity}")
            )
          ])
        )
      ])

    switch_node = E.switch_stmt(E.id("pc"), cases ++ [default_case])

    loop_body =
      if has_try do
        is_beam_err = E.binary("instanceof", E.id("_err"), rt_id("BeamError"))

        catch_handler = [
          E.if_stmt(
            E.binary(">", E.member(E.id("_cs"), "length"), E.lit(0)),
            [
              E.expr_stmt(E.assign(E.id("_caught"), E.lit(true))),
              E.expr_stmt(E.assign(E.id("pc"), E.call(E.member(E.id("_cs"), "pop"), []))),
              E.expr_stmt(
                E.assign(
                  x_reg(0),
                  rt_call("atom", [
                    E.conditional(
                      is_beam_err,
                      E.logical("||", E.member(E.id("_err"), "kind"), E.lit("error")),
                      E.lit("error")
                    )
                  ])
                )
              ),
              E.expr_stmt(
                E.assign(
                  x_reg(1),
                  E.conditional(
                    is_beam_err,
                    E.member(E.id("_err"), "reason"),
                    rt_call("binaryFromString", [
                      E.call(E.id("String"), [
                        E.logical("||", E.member(E.id("_err"), "message"), E.id("_err"))
                      ])
                    ])
                  )
                )
              ),
              E.expr_stmt(E.assign(x_reg(2), E.id("_err"))),
              E.continue_stmt()
            ]
          ),
          E.throw_stmt(E.id("_err"))
        ]

        [
          %{
            type: "TryStatement",
            block: E.block([switch_node]),
            handler: %{
              type: "CatchClause",
              param: E.id("_err"),
              body: E.block(catch_handler)
            },
            finalizer: :null
          }
        ]
      else
        [switch_node]
      end

    param_regs =
      if arity > 0, do: Enum.map(0..(arity - 1)//1, fn i -> E.id("x#{i}") end), else: []

    params = [E.id("vm"), E.id("proc") | param_regs]

    extra_xs = if max_x >= arity, do: Enum.map(arity..max_x//1, &"x#{&1}"), else: []
    ys = if max_y >= 0, do: Enum.map(0..max_y//1, &"y#{&1}"), else: []
    frs = if max_fr >= 0, do: Enum.map(0..max_fr//1, &"fr#{&1}"), else: []
    local_names = extra_xs ++ ys ++ frs

    local_decl =
      case local_names do
        [] -> []
        names -> [E.var_decls("let", names)]
      end

    fn_stmts =
      local_decl ++
        [E.var_decl("let", "pc", E.lit(entry_label))] ++
        if(
          has_try,
          do: [
            E.var_decl("const", "_cs", E.array([])),
            E.var_decl("let", "_caught", E.lit(false))
          ],
          else: []
        ) ++
        [E.while_stmt(E.lit(true), loop_body)]

    E.fn_decl(js_name, params, fn_stmts, is_async)
  end

  defp scan_max_regs(insns, arity, has_try) do
    init_x = max(0, arity - 1)
    init_x = if has_try, do: max(init_x, 2), else: init_x

    Enum.reduce(insns, {init_x, -1, -1}, fn insn, acc ->
      acc = scan_term_regs(insn, acc)
      scan_implicit_regs(insn, acc)
    end)
  end

  defp scan_term_regs({:x, i}, {mx, my, mfr}) when is_integer(i), do: {max(mx, i), my, mfr}
  defp scan_term_regs({:y, i}, {mx, my, mfr}) when is_integer(i), do: {mx, max(my, i), mfr}
  defp scan_term_regs({:fr, i}, {mx, my, mfr}) when is_integer(i), do: {mx, my, max(mfr, i)}
  defp scan_term_regs({:literal, _}, acc), do: acc

  defp scan_term_regs(t, acc) when is_tuple(t) do
    t |> Tuple.to_list() |> Enum.reduce(acc, &scan_term_regs/2)
  end

  defp scan_term_regs([h | t], acc) do
    acc = scan_term_regs(h, acc)
    scan_term_regs(t, acc)
  end

  defp scan_term_regs(_, acc), do: acc

  defp scan_implicit_regs({:call, a, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:call_only, a, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:call_last, a, _, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:call_ext, a, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:call_ext_only, a, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:call_ext_last, a, _, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:call_fun, a}, {mx, my, mfr}), do: {max(mx, a), my, mfr}
  defp scan_implicit_regs({:call_fun2, _, a, _}, {mx, my, mfr}), do: {max(mx, max(0, a - 1)), my, mfr}
  defp scan_implicit_regs({:apply, a}, {mx, my, mfr}), do: {max(mx, a + 1), my, mfr}
  defp scan_implicit_regs({:apply_last, a, _}, {mx, my, mfr}), do: {max(mx, a + 1), my, mfr}
  defp scan_implicit_regs(:send, {mx, my, mfr}), do: {max(mx, 1), my, mfr}
  defp scan_implicit_regs(:raw_raise, {mx, my, mfr}), do: {max(mx, 2), my, mfr}
  defp scan_implicit_regs({:allocate, n, _}, {mx, my, mfr}) when n > 0, do: {mx, max(my, n - 1), mfr}
  defp scan_implicit_regs({:allocate_heap, n, _, _}, {mx, my, mfr}) when n > 0, do: {mx, max(my, n - 1), mfr}
  defp scan_implicit_regs({:allocate_zero, n, _}, {mx, my, mfr}) when n > 0, do: {mx, max(my, n - 1), mfr}
  defp scan_implicit_regs({:allocate_heap_zero, n, _, _}, {mx, my, mfr}) when n > 0, do: {mx, max(my, n - 1), mfr}
  defp scan_implicit_regs({:trim, n, rem}, {mx, my, mfr}) when rem > 0, do: {mx, max(my, n + rem - 1), mfr}
  defp scan_implicit_regs(_, acc), do: acc

  defp has_try_insns?(insns) do
    Enum.any?(insns, fn
      {:try, _, _} -> true
      {:catch, _, _} -> true
      _ -> false
    end)
  end

  defp parse_line_loc(info) when is_list(info) do
    Enum.find_value(info, fn
      {:location, file, line} when is_integer(line) and line > 0 ->
        file_str = if is_list(file), do: List.to_string(file), else: to_string(file)
        %{source: file_str, start: %{line: line, column: 0}}

      _ ->
        nil
    end)
  end

  defp parse_line_loc(_), do: nil

  defp attach_loc(node, nil), do: node
  defp attach_loc(node, loc) when is_map(node), do: Map.put(node, :loc, loc)

  defp split_into_label_blocks(insns) do
    {blocks, cur_label, cur_insns} =
      Enum.reduce(insns, {[], nil, []}, fn
        {:label, n}, {acc, nil, _} ->
          {acc, n, []}

        {:label, n}, {acc, prev_lbl, prev_insns} ->
          {[{prev_lbl, Enum.reverse(prev_insns)} | acc], n, []}

        insn, {acc, cur_lbl, cur_list} ->
          {acc, cur_lbl, [insn | cur_list]}
      end)

    blocks =
      if cur_label != nil do
        [{cur_label, Enum.reverse(cur_insns)} | blocks]
      else
        blocks
      end

    Enum.reverse(blocks)
  end

  # ---- Instruction emitter (returns list of ESTree statements) ----

  defp emit_insn({:trim, n, _rem}, %{max_y: max_y}) when n > 0 and max_y >= n do
    Enum.map(0..(max_y - n)//1, fn i ->
      E.expr_stmt(E.assign(y_reg(i), y_reg(i + n)))
    end)
  end

  defp emit_insn({:trim, _n, _rem}, _ctx), do: []

  defp emit_insn(
         {:call_only, arity, {t_mod, t_fun, arity}},
         %{mod_atom: t_mod, fun_atom: t_fun, arity: arity, entry_label: entry_label, is_async: is_async}
       ) do
    emit_self_tail_call(entry_label, is_async)
  end

  defp emit_insn(
         {:call_last, arity, {t_mod, t_fun, arity}, _dealloc},
         %{mod_atom: t_mod, fun_atom: t_fun, arity: arity, entry_label: entry_label, is_async: is_async}
       ) do
    emit_self_tail_call(entry_label, is_async)
  end

  defp emit_insn({:call, arity, {t_mod, t_fun, _}}, ctx) do
    [emit_direct_or_vm_call(t_mod, t_fun, arity, ctx)]
  end

  defp emit_insn({:call_only, arity, {t_mod, t_fun, _}}, ctx) do
    [emit_direct_or_vm_tail_call(t_mod, t_fun, arity, ctx)]
  end

  defp emit_insn({:call_last, arity, {t_mod, t_fun, _}, _dealloc}, ctx) do
    [emit_direct_or_vm_tail_call(t_mod, t_fun, arity, ctx)]
  end

  defp emit_insn({:call_ext, arity, {:extfunc, mod, fun, _}}, ctx) do
    [emit_ext_call(mod, fun, arity, ctx)]
  end

  defp emit_insn({:call_ext_only, arity, {:extfunc, mod, fun, _}}, ctx) do
    [emit_ext_tail_call(mod, fun, arity, ctx)]
  end

  defp emit_insn({:call_ext_last, arity, {:extfunc, mod, fun, _}, _dealloc}, ctx) do
    [emit_ext_tail_call(mod, fun, arity, ctx)]
  end

  defp emit_insn({:call_fun, arity}, ctx) do
    [
      E.block(
        [
          E.var_decl("const", "_fn", x_reg(arity)),
          E.if_stmt(
            E.unary("!", rt_call("isFun", [E.id("_fn")])),
            [
              E.throw_stmt(
                E.new_expr(rt_id("BeamError"), [
                  rt_call("tuple", [rt_call("atom", [E.lit("badfun")]), E.id("_fn")])
                ])
              )
            ]
          )
        ] ++
          emit_maybe_await_x0(
            E.call(E.member(E.id("vm"), "callFunMaybeAsync"), [
              E.id("proc"),
              E.id("_fn"),
              emit_x_args(arity)
            ]),
            ctx.is_async
          )
      )
    ]
  end

  defp emit_insn({:call_fun2, _tag, arity, fun_reg}, ctx) do
    [
      E.block(
        [
          E.var_decl("const", "_fn", emit_val(fun_reg)),
          E.if_stmt(
            E.unary("!", rt_call("isFun", [E.id("_fn")])),
            [
              E.throw_stmt(
                E.new_expr(rt_id("BeamError"), [
                  rt_call("tuple", [rt_call("atom", [E.lit("badfun")]), E.id("_fn")])
                ])
              )
            ]
          )
        ] ++
          emit_maybe_await_x0(
            E.call(E.member(E.id("vm"), "callFunMaybeAsync"), [
              E.id("proc"),
              E.id("_fn"),
              emit_x_args(arity)
            ]),
            ctx.is_async
          )
      )
    ]
  end

  defp emit_insn({:apply, arity}, ctx) do
    [
      E.block(
        [
          E.if_stmt(
            E.logical(
              "||",
              E.unary("!", rt_call("isAtom", [x_reg(arity)])),
              E.unary("!", rt_call("isAtom", [x_reg(arity + 1)]))
            ),
            [E.throw_stmt(E.new_expr(rt_id("BeamError"), [rt_call("atom", [E.lit("badarg")])]))]
          )
        ] ++
          emit_maybe_await_x0(
            E.call(E.member(E.id("vm"), "callMaybeAsync"), [
              E.id("proc"),
              E.member(x_reg(arity), "name"),
              E.member(x_reg(arity + 1), "name"),
              E.lit(arity),
              emit_x_args(arity)
            ]),
            ctx.is_async
          )
      )
    ]
  end

  defp emit_insn(:send, _ctx) do
    [
      E.expr_stmt(
        E.assign(
          x_reg(0),
          E.call(E.id("bif_erlang_send_2"), [E.id("vm"), E.id("proc"), E.array([x_reg(0), x_reg(1)])])
        )
      )
    ]
  end

  defp emit_insn({:bif, name, :nofail, args, dst}, ctx) when name not in @inline_float_bifs do
    emit_direct_bif(name, 0, args, dst, ctx)
  end

  defp emit_insn({:bif, name, {:f, fail}, args, dst}, ctx) when name not in @inline_float_bifs do
    emit_direct_bif(name, fail, args, dst, ctx)
  end

  defp emit_insn({:gc_bif, name, :nofail, _live, args, dst}, ctx) when name not in @inline_float_bifs do
    emit_direct_bif(name, 0, args, dst, ctx)
  end

  defp emit_insn({:gc_bif, name, {:f, fail}, _live, args, dst}, ctx) when name not in @inline_float_bifs do
    emit_direct_bif(name, fail, args, dst, ctx)
  end

  defp emit_insn(insn, ctx) do
    emit_insn(insn, ctx.mod_name, ctx.fun_name, ctx.arity)
  end

  defp emit_maybe_await_x0(call_expr, false) do
    [E.expr_stmt(E.assign(x_reg(0), call_expr))]
  end

  defp emit_maybe_await_x0(call_expr, true) do
    [
      E.expr_stmt(E.assign(x_reg(0), call_expr)),
      E.if_stmt(E.binary("instanceof", x_reg(0), E.id("Promise")), [
        E.expr_stmt(E.assign(x_reg(0), E.await_expr(x_reg(0))))
      ])
    ]
  end

  defp emit_self_tail_call(entry_label, false) do
    jump_to(entry_label)
  end

  defp emit_self_tail_call(entry_label, true) do
    cond_expr =
      E.logical(
        "||",
        E.binary("<=", E.update("--", E.member(E.id("proc"), "reductions"), true), E.lit(0)),
        E.member(E.id("proc"), "suspended")
      )

    [
      E.if_stmt(cond_expr, [
        E.expr_stmt(
          E.await_expr(
            E.call(E.member(E.member(E.id("vm"), "scheduler"), "maybeYield"), [E.id("proc")])
          )
        )
      ])
      | jump_to(entry_label)
    ]
  end

  defp direct_call_args(arity) do
    regs = if arity > 0, do: Enum.map(0..(arity - 1)//1, &x_reg/1), else: []
    [E.id("vm"), E.id("proc") | regs]
  end

  defp emit_direct_or_vm_call(mod, fun, arity, ctx, lookup_mod \\ nil) do
    target = {lookup_mod || mod, fun, arity}

    case Map.get(ctx.fn_name_map, target) do
      nil ->
        call_expr =
          E.call(E.member(E.id("vm"), "callMaybeAsync"), [
            E.id("proc"),
            E.lit(Atom.to_string(mod)),
            E.lit(Atom.to_string(fun)),
            E.lit(arity),
            emit_x_args(arity)
          ])

        if ctx.is_async do
          E.block(emit_maybe_await_x0(call_expr, true))
        else
          E.expr_stmt(E.assign(x_reg(0), call_expr))
        end

      js_name ->
        raw_call = E.call(E.id(js_name), direct_call_args(arity))
        target_async = MapSet.member?(ctx.async_set, target)
        target_may_tc = MapSet.member?(ctx.may_tail_call_set, target)

        expr =
          cond do
            target_async and target_may_tc ->
              E.await_expr(rt_call("runAsync", [E.id("vm"), E.id("proc"), raw_call]))

            target_async ->
              E.await_expr(raw_call)

            target_may_tc ->
              rt_call("runSync", [E.id("vm"), E.id("proc"), raw_call])

            true ->
              raw_call
          end

        E.expr_stmt(E.assign(x_reg(0), expr))
    end
  end

  defp emit_direct_or_vm_tail_call(mod, fun, arity, ctx, lookup_mod \\ nil) do
    resolved = lookup_mod || mod
    target = {resolved, fun, arity}

    case Map.get(ctx.fn_name_map, target) do
      nil ->
        vm_tail_call(Atom.to_string(mod), Atom.to_string(fun), arity)

      js_name ->
        if MapSet.member?(ctx.leaf_sync_set, target) do
          E.return_stmt(E.call(E.id(js_name), direct_call_args(arity)))
        else
          emit_zero_alloc_tail_call(js_name, arity)
        end
    end
  end

  defp emit_zero_alloc_tail_call(js_name, arity) when arity in 0..8 do
    regs = if arity > 0, do: Enum.map(0..(arity - 1)//1, &x_reg/1), else: []
    E.return_stmt(rt_call("tailCall#{arity}", [E.id("proc"), E.id(js_name) | regs]))
  end

  defp emit_zero_alloc_tail_call(js_name, arity) do
    E.return_stmt(rt_call("tailCallN", [E.id("proc"), E.id(js_name), emit_x_args(arity)]))
  end

  defp emit_ext_call(mod, fun, arity, ctx) do
    resolved = resolve_ext_mod(mod)
    mfa = {resolved, fun, arity}

    if nif_implemented?(mfa) do
      cond do
        resolved == :erlang and MapSet.member?(@positional_erlang_bifs, {fun, arity}) ->
          regs = if arity > 0, do: Enum.map(0..(arity - 1)//1, &x_reg/1), else: []
          E.expr_stmt(E.assign(x_reg(0), E.call(E.id(positional_erlang_name(fun, arity)), regs)))

        always_async_mfa?(mfa) ->
          bif_name = bif_export_name(resolved, fun, arity)
          raw_call = E.call(E.id(bif_name), [E.id("vm"), E.id("proc"), emit_x_args(arity)])

          E.expr_stmt(
            E.assign(x_reg(0), E.await_expr(rt_call("runAsync", [E.id("vm"), E.id("proc"), raw_call])))
          )

        maybe_async_bif?(mfa) and ctx.is_async ->
          bif_name = bif_export_name(resolved, fun, arity)
          raw_call = E.call(E.id(bif_name), [E.id("vm"), E.id("proc"), emit_x_args(arity)])
          E.block(emit_maybe_await_x0(rt_call("runMaybeAsync", [E.id("vm"), E.id("proc"), raw_call]), true))

        true ->
          bif_name = bif_export_name(resolved, fun, arity)
          raw_call = E.call(E.id(bif_name), [E.id("vm"), E.id("proc"), emit_x_args(arity)])
          E.expr_stmt(E.assign(x_reg(0), raw_call))
      end
    else
      emit_direct_or_vm_call(mod, fun, arity, ctx, resolved)
    end
  end

  defp emit_ext_tail_call(mod, fun, arity, ctx) do
    resolved = resolve_ext_mod(mod)
    mfa = {resolved, fun, arity}

    if nif_implemented?(mfa) do
      cond do
        resolved == :erlang and MapSet.member?(@positional_erlang_bifs, {fun, arity}) ->
          regs = if arity > 0, do: Enum.map(0..(arity - 1)//1, &x_reg/1), else: []
          E.return_stmt(E.call(E.id(positional_erlang_name(fun, arity)), regs))

        always_async_mfa?(mfa) ->
          bif_name = bif_export_name(resolved, fun, arity)
          raw_call = E.call(E.id(bif_name), [E.id("vm"), E.id("proc"), emit_x_args(arity)])
          E.return_stmt(E.await_expr(rt_call("runAsync", [E.id("vm"), E.id("proc"), raw_call])))

        true ->
          bif_name = bif_export_name(resolved, fun, arity)
          raw_call = E.call(E.id(bif_name), [E.id("vm"), E.id("proc"), emit_x_args(arity)])
          E.return_stmt(raw_call)
      end
    else
      emit_direct_or_vm_tail_call(mod, fun, arity, ctx, resolved)
    end
  end

  defp emit_direct_bif(bif_name, fail, args, dst, ctx) do
    arity = length(args)
    mfa = {:erlang, bif_name, arity}

    stmts =
      cond do
        MapSet.member?(@positional_erlang_bifs, {bif_name, arity}) ->
          pos_name = positional_erlang_name(bif_name, arity)
          call_expr = E.call(E.id(pos_name), Enum.map(args, &emit_val/1))
          [E.expr_stmt(E.assign(emit_dst(dst), call_expr))]

        always_async_mfa?(mfa) ->
          export_name = bif_export_name(:erlang, bif_name, arity)
          raw_call = E.call(E.id(export_name), [E.id("vm"), E.id("proc"), E.array(Enum.map(args, &emit_val/1))])
          [E.expr_stmt(E.assign(emit_dst(dst), E.await_expr(rt_call("runAsync", [E.id("vm"), E.id("proc"), raw_call]))))]

        maybe_async_bif?(mfa) and ctx.is_async ->
          export_name = bif_export_name(:erlang, bif_name, arity)
          raw_call = E.call(E.id(export_name), [E.id("vm"), E.id("proc"), E.array(Enum.map(args, &emit_val/1))])
          d = emit_dst(dst)

          [
            E.expr_stmt(E.assign(d, rt_call("runMaybeAsync", [E.id("vm"), E.id("proc"), raw_call]))),
            E.if_stmt(E.binary("instanceof", d, E.id("Promise")), [
              E.expr_stmt(E.assign(d, E.await_expr(d)))
            ])
          ]

        true ->
          export_name = bif_export_name(:erlang, bif_name, arity)
          raw_call = E.call(E.id(export_name), [E.id("vm"), E.id("proc"), E.array(Enum.map(args, &emit_val/1))])
          [E.expr_stmt(E.assign(emit_dst(dst), raw_call))]
      end

    if fail == 0 do
      stmts
    else
      [E.try_stmt(stmts, jump_to(fail))]
    end
  end

  defp emit_insn({:test_heap, _, _}, _, _, _), do: []
  defp emit_insn(:fclearerror, _, _, _), do: []
  defp emit_insn({:fcheckerror, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_reserve, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_bind, _, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_use, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_clear, _}, _, _, _), do: []
  defp emit_insn({:deallocate, _}, _, _, _), do: []
  defp emit_insn({:allocate, _, _}, _, _, _), do: []
  defp emit_insn({:allocate_heap, _, _, _}, _, _, _), do: []
  defp emit_insn(:int_code_end, _, _, _), do: []
  defp emit_insn(:nif_start, _, _, _), do: []

  defp emit_insn({:allocate_zero, n, _}, _, _, _) when n > 0 do
    Enum.map(0..(n - 1)//1, fn i ->
      E.expr_stmt(E.assign(y_reg(i), rt_id("NIL")))
    end)
  end

  defp emit_insn({:allocate_zero, 0, _}, _, _, _), do: []

  defp emit_insn({:allocate_heap_zero, n, _, _}, _, _, _) when n > 0 do
    Enum.map(0..(n - 1)//1, fn i ->
      E.expr_stmt(E.assign(y_reg(i), rt_id("NIL")))
    end)
  end

  defp emit_insn({:allocate_heap_zero, 0, _, _}, _, _, _), do: []

  defp emit_insn({:init_yregs, {:list, regs}}, _, _, _) do
    Enum.map(regs, fn r -> E.expr_stmt(E.assign(emit_dst(r), rt_id("NIL"))) end)
  end

  # ---- Float register ops ----

  defp emit_insn({:fconv, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("toNumber", [emit_val(src)])))]
  end

  defp emit_insn({:fmove, {:fr, _} = src, {:fr, _} = dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), emit_val(src)))]
  end

  defp emit_insn({:fmove, {:fr, _} = src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("float", [emit_val(src)])))]
  end

  defp emit_insn({:fmove, src, {:fr, _} = dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("toNumber", [emit_val(src)])))]
  end

  defp emit_insn({:bif, :fadd, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("+", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fsub, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("-", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fmul, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("*", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fdiv, _fail, [a, b], dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_fd", E.binary("/", emit_val(a), emit_val(b))),
        E.if_stmt(
          E.unary("!", E.call(E.member(E.id("Number"), "isFinite"), [E.id("_fd")])),
          [E.throw_stmt(E.new_expr(rt_id("BeamError"), [rt_call("atom", [E.lit("badarith")])]))]
        ),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_fd")))
      ])
    ]
  end

  defp emit_insn({:bif, :fnegate, _fail, [a], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.unary("-", emit_val(a))))]
  end

  # ---- Control / Data movement ----

  defp emit_insn({:func_info, {:atom, mod}, {:atom, fun}, arity}, _, _, _) do
    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("atom", [E.lit("function_clause")]),
          E.lit("function_clause: #{mod}.#{fun}/#{arity}")
        ])
      )
    ]
  end

  defp emit_insn({:move, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), emit_val(src)))]
  end

  defp emit_insn({:swap, a, b}, _, _, _) do
    da = emit_dst(a)
    db = emit_dst(b)
    [E.expr_stmt(E.assign(E.array_pattern([da, db]), E.array([db, da])))]
  end

  defp emit_insn({:jump, {:f, lbl}}, _, _, _) do
    jump_to(lbl)
  end

  defp emit_insn(:return, _, _, _) do
    [E.return_stmt(x_reg(0))]
  end

  # ---- Calls ----

  defp emit_insn({:apply_last, arity, _dealloc}, _, _, _) do
    [
      E.if_stmt(
        E.logical(
          "||",
          E.unary("!", rt_call("isAtom", [x_reg(arity)])),
          E.unary("!", rt_call("isAtom", [x_reg(arity + 1)]))
        ),
        [E.throw_stmt(E.new_expr(rt_id("BeamError"), [rt_call("atom", [E.lit("badarg")])]))]
      ),
      E.return_stmt(
        rt_call("tailCall", [
          E.member(x_reg(arity), "name"),
          E.member(x_reg(arity + 1), "name"),
          E.lit(arity),
          emit_x_args(arity)
        ])
      )
    ]
  end

  # ---- Binary pattern matching test instructions (5- and 6-tuple forms) ----

  defp emit_insn({:test, :has_map_fields, {:f, fail}, map_reg, {:list, keys}}, _, _, _) do
    mv = emit_val(map_reg)

    cond_expr =
      Enum.reduce(keys, rt_call("isMap", [mv]), fn k, acc ->
        E.logical("&&", acc, rt_call("mapHasKey", [mv, emit_val(k)]))
      end)

    [E.if_stmt(E.unary("!", cond_expr), jump_to(fail))]
  end

  defp emit_insn({:test, :bs_start_match3, {:f, fail}, _live, [src], dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_bs", rt_call("bsStartMatch", [emit_val(src)])),
        E.if_stmt(E.binary("===", E.id("_bs"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bs")))
      ])
    ]
  end

  defp emit_insn({:test, :bs_start_match4, {:f, fail}, _live, src, dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_bs", rt_call("bsStartMatch", [emit_val(src)])),
        E.if_stmt(E.binary("===", E.id("_bs"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bs")))
      ])
    ]
  end

  defp emit_insn({:test, :bs_start_match4, {:atom, _}, _live, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("bsStartMatch", [emit_val(src)])))]
  end

  defp emit_insn(
         {:test, :bs_get_integer2, {:f, fail}, _live, [ctx_reg, size_reg, unit, flags], dst},
         _,
         _,
         _
       ) do
    {signed, little} = parse_field_flags(flags)
    bits_expr = bs_bits_expr(size_reg, unit)

    [
      E.block([
        E.var_decl(
          "const",
          "_bi",
          rt_call("bsReadInt", [emit_val(ctx_reg), bits_expr, E.lit(signed), E.lit(little)])
        ),
        E.if_stmt(E.binary("===", E.id("_bi"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bi")))
      ])
    ]
  end

  defp emit_insn(
         {:test, :bs_get_float2, {:f, fail}, _live, [ctx_reg, size_reg, unit, flags], dst},
         _,
         _,
         _
       ) do
    {_signed, little} = parse_field_flags(flags)
    bits_expr = bs_bits_expr(size_reg, unit)

    [
      E.block([
        E.var_decl(
          "const",
          "_bf",
          rt_call("bsReadFloat", [emit_val(ctx_reg), bits_expr, E.lit(little)])
        ),
        E.if_stmt(E.binary("===", E.id("_bf"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bf")))
      ])
    ]
  end

  defp emit_insn(
         {:test, :bs_get_binary2, {:f, fail}, _live, [ctx_reg, size_reg, unit, _flags], dst},
         _,
         _,
         _
       ) do
    ctx = emit_val(ctx_reg)

    case size_reg do
      {:atom, :all} ->
        rem_bits = E.binary("-", E.member(ctx, "bitLength"), E.member(ctx, "bitPos"))

        check_unit =
          if unit > 1 do
            [E.if_stmt(E.binary("!==", E.binary("%", rem_bits, E.lit(unit)), E.lit(0)), jump_to(fail))]
          else
            []
          end

        check_unit ++
          [
            E.expr_stmt(E.assign(emit_dst(dst), rt_call("bsGetTail", [ctx]))),
            E.expr_stmt(E.assign(E.member(ctx, "bitPos"), E.member(ctx, "bitLength")))
          ]

      _ ->
        bits_expr = bs_bits_expr(size_reg, unit)

        [
          E.block([
            E.var_decl("const", "_bb", rt_call("bsReadBinary", [ctx, bits_expr])),
            E.if_stmt(E.binary("===", E.id("_bb"), E.lit(:null)), jump_to(fail)),
            E.expr_stmt(E.assign(emit_dst(dst), E.id("_bb")))
          ])
        ]
    end
  end

  defp emit_insn({:test, :bs_get_utf8, {:f, fail}, [ctx_reg, _live, _flags, dst]}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_u8", rt_call("bsReadUtf8", [emit_val(ctx_reg)])),
        E.if_stmt(E.binary("===", E.id("_u8"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_u8")))
      ])
    ]
  end

  defp emit_insn({:test, :bs_get_utf16, {:f, fail}, [ctx_reg, _live, flags, dst]}, _, _, _) do
    {_signed, little} = parse_field_flags(flags)

    [
      E.block([
        E.var_decl("const", "_u16", rt_call("bsReadUtf16", [emit_val(ctx_reg), E.lit(little)])),
        E.if_stmt(E.binary("===", E.id("_u16"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_u16")))
      ])
    ]
  end

  defp emit_insn({:test, :bs_get_utf32, {:f, fail}, [ctx_reg, _live, flags, dst]}, _, _, _) do
    {_signed, little} = parse_field_flags(flags)

    [
      E.block([
        E.var_decl("const", "_u32", rt_call("bsReadUtf32", [emit_val(ctx_reg), E.lit(little)])),
        E.if_stmt(E.binary("===", E.id("_u32"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_u32")))
      ])
    ]
  end

  defp emit_insn({:test, :bs_skip_bits2, {:f, fail}, [ctx_reg, size_reg, unit, _flags]}, _, _, _) do
    bits_expr = bs_bits_expr(size_reg, unit)

    [
      E.if_stmt(
        E.unary("!", rt_call("bsSkipBits", [emit_val(ctx_reg), bits_expr])),
        jump_to(fail)
      )
    ]
  end

  defp emit_insn({:test, :bs_test_unit, {:f, fail}, [ctx_reg, unit]}, _, _, _) do
    ctx = emit_val(ctx_reg)
    rem_bits = E.binary("-", E.member(ctx, "bitLength"), E.member(ctx, "bitPos"))
    [E.if_stmt(E.binary("!==", E.binary("%", rem_bits, E.lit(unit)), E.lit(0)), jump_to(fail))]
  end

  # ---- General Tests & Selects ----

  defp emit_insn({:test, pred, {:f, fail}, args}, _, _, _) do
    [E.if_stmt(E.unary("!", emit_test_cond(pred, args)), jump_to(fail))]
  end

  defp emit_insn({:select_val, src, {:f, fail}, {:list, pairs}}, _, _, _) do
    chain =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.reverse()
      |> Enum.reduce(E.block(jump_to(fail)), fn [val, {:f, lbl}], alt ->
        E.if_stmt(rt_call("eqExact", [E.id("_sv"), emit_val(val)]), jump_to(lbl), alt)
      end)

    [E.block([E.var_decl("const", "_sv", emit_val(src)), chain])]
  end

  defp emit_insn({:select_tuple_arity, src, {:f, fail}, {:list, pairs}}, _, _, _) do
    chain =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.reverse()
      |> Enum.reduce(E.block(jump_to(fail)), fn [arity, {:f, lbl}], alt ->
        cond_expr =
          E.logical(
            "&&",
            rt_call("isTuple", [E.id("_st")]),
            E.binary(
              "===",
              E.member(E.member(E.id("_st"), "elements"), "length"),
              E.lit(arity)
            )
          )

        E.if_stmt(cond_expr, jump_to(lbl), alt)
      end)

    [E.block([E.var_decl("const", "_st", emit_val(src)), chain])]
  end

  # ---- Tuples / Lists / Maps / Funs ----

  defp emit_insn({:put_tuple2, dst, {:list, elems}}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("tuple", Enum.map(elems, &emit_val/1))))]
  end

  defp emit_insn({:get_tuple_element, src, idx, dst}, _, _, _) do
    [
      E.expr_stmt(
        E.assign(emit_dst(dst), E.index(E.member(emit_val(src), "elements"), E.lit(idx)))
      )
    ]
  end

  defp emit_insn({:set_tuple_element, val, dst, idx}, _, _, _) do
    d = emit_dst(dst)

    mapped =
      E.call(E.member(E.member(d, "elements"), "map"), [
        E.arrow_fn(
          [E.id("_e"), E.id("_i")],
          [
            E.return_stmt(
              E.conditional(
                E.binary("===", E.id("_i"), E.lit(idx)),
                emit_val(val),
                E.id("_e")
              )
            )
          ],
          false
        )
      ])

    [E.expr_stmt(E.assign(d, rt_call("tuple", [E.spread(mapped)])))]
  end

  defp emit_insn({:put_list, hd, tl, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("cons", [emit_val(hd), emit_val(tl)])))]
  end

  defp emit_insn({:get_list, src, hd_dst, tl_dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_gl", emit_val(src)),
        E.expr_stmt(E.assign(emit_dst(hd_dst), E.member(E.id("_gl"), "head"))),
        E.expr_stmt(E.assign(emit_dst(tl_dst), E.member(E.id("_gl"), "tail")))
      ])
    ]
  end

  defp emit_insn({:get_hd, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.member(emit_val(src), "head")))]
  end

  defp emit_insn({:get_tl, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.member(emit_val(src), "tail")))]
  end

  defp emit_insn({:get_map_elements, {:f, fail}, src, {:list, pairs}}, _, _, _) do
    steps =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.map(fn [k, d] ->
        E.block([
          E.var_decl("const", "_mv", rt_call("mapGet", [E.id("_gm"), emit_val(k)])),
          E.if_stmt(E.binary("===", E.id("_mv"), E.id("undefined")), jump_to(fail)),
          E.expr_stmt(E.assign(emit_dst(d), E.id("_mv")))
        ])
      end)

    [
      E.block(
        [
          E.var_decl("const", "_gm", emit_val(src)),
          E.if_stmt(E.unary("!", rt_call("isMap", [E.id("_gm")])), jump_to(fail))
        ] ++ steps
      )
    ]
  end

  defp emit_insn({:put_map_assoc, _fail, src, dst, _live, {:list, pairs}}, _, _, _) do
    updates =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.map(fn [k, v] ->
        E.expr_stmt(E.assign(E.id("_pm"), rt_call("mapPut", [E.id("_pm"), emit_val(k), emit_val(v)])))
      end)

    [
      E.block(
        [E.var_decl("let", "_pm", emit_val(src))] ++
          updates ++
          [E.expr_stmt(E.assign(emit_dst(dst), E.id("_pm")))]
      )
    ]
  end

  defp emit_insn({:put_map_exact, {:f, fail}, src, dst, _live, {:list, pairs}}, _, _, _) do
    updates =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.flat_map(fn [k, v] ->
        kv = emit_val(k)

        [
          E.if_stmt(
            E.unary("!", rt_call("mapHasKey", [E.id("_pm"), kv])),
            fail_or_throw_term(
              fail,
              rt_call("tuple", [rt_call("atom", [E.lit("badkey")]), kv, E.id("_pm")])
            )
          ),
          E.expr_stmt(E.assign(E.id("_pm"), rt_call("mapPut", [E.id("_pm"), kv, emit_val(v)])))
        ]
      end)

    [
      E.block(
        [
          E.var_decl("let", "_pm", emit_val(src)),
          E.if_stmt(
            E.unary("!", rt_call("isMap", [E.id("_pm")])),
            fail_or_throw_term(
              fail,
              rt_call("tuple", [rt_call("atom", [E.lit("badmap")]), E.id("_pm")])
            )
          )
        ] ++
          updates ++
          [E.expr_stmt(E.assign(emit_dst(dst), E.id("_pm")))]
      )
    ]
  end

  defp emit_insn({:make_fun3, {mod, fun, arity}, _idx, _uniq, dst, {:list, env}}, _, _, _) do
    user_arity = arity - length(env)

    [
      E.expr_stmt(
        E.assign(
          emit_dst(dst),
          rt_call("makeFun", [
            E.lit(Atom.to_string(mod)),
            E.lit(Atom.to_string(fun)),
            E.lit(user_arity),
            E.array(Enum.map(env, &emit_val/1))
          ])
        )
      )
    ]
  end

  # ---- Selective Receive & Timers ----

  defp emit_insn({:loop_rec, {:f, wait_lbl}, dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_msg", E.call(E.member(E.id("proc"), "peekMessage"), [])),
        E.if_stmt(E.binary("===", E.id("_msg"), E.id("undefined")), jump_to(wait_lbl)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_msg")))
      ])
    ]
  end

  defp emit_insn(:remove_message, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("proc"), "removeMessage"), []))]
  end

  defp emit_insn({:loop_rec_end, {:f, loop_lbl}}, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("proc"), "advanceScan"), [])) | jump_to(loop_lbl)]
  end

  defp emit_insn({:wait, {:f, loop_lbl}}, _, _, _) do
    [
      E.expr_stmt(
        E.await_expr(E.call(E.member(E.id("proc"), "waitForMessage"), [E.lit("infinity")]))
      )
      | jump_to(loop_lbl)
    ]
  end

  defp emit_insn({:wait_timeout, {:f, loop_lbl}, timeout_src}, _, _, _) do
    is_inf =
      E.logical(
        "&&",
        rt_call("isAtom", [E.id("_t")]),
        E.binary("===", E.member(E.id("_t"), "name"), E.lit("infinity"))
      )

    is_valid_int =
      E.logical(
        "&&",
        rt_call("isInteger", [E.id("_t")]),
        E.logical(
          "&&",
          E.binary(">=", E.call(E.id("Number"), [E.id("_t")]), E.lit(0)),
          E.binary("<=", E.call(E.id("Number"), [E.id("_t")]), E.lit(4_294_967_295))
        )
      )

    [
      E.block([
        E.var_decl("const", "_t", emit_val(timeout_src)),
        E.if_stmt(
          E.unary("!", E.logical("||", is_inf, is_valid_int)),
          [
            E.throw_stmt(
              E.new_expr(rt_id("BeamError"), [rt_call("atom", [E.lit("timeout_value")])])
            )
          ]
        ),
        E.var_decl(
          "const",
          "_ms",
          E.conditional(is_inf, E.lit("infinity"), rt_call("toNumber", [E.id("_t")]))
        ),
        E.var_decl(
          "const",
          "_res",
          E.await_expr(E.call(E.member(E.id("proc"), "waitForMessage"), [E.id("_ms")]))
        ),
        E.if_stmt(E.binary("===", E.id("_res"), E.lit("message")), jump_to(loop_lbl))
      ])
    ]
  end

  defp emit_insn(:timeout, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("proc"), "resetScan"), []))]
  end

  # ---- Binary pattern matching & construction (OTP 29) ----

  defp emit_insn({:bs_start_match4, {:f, fail}, _live, src, dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_bs", rt_call("bsStartMatch", [emit_val(src)])),
        E.if_stmt(E.binary("===", E.id("_bs"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bs")))
      ])
    ]
  end

  defp emit_insn({:bs_start_match4, {:atom, _}, _live, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("bsStartMatch", [emit_val(src)])))]
  end

  defp emit_insn(:bs_init_writable, _, _, _) do
    [E.expr_stmt(E.assign(x_reg(0), rt_call("binary", [E.array([])])))]
  end

  defp emit_insn({:bs_match, {:f, fail}, ctx_reg, {:commands, cmds}}, _, _, _) do
    ctx = emit_val(ctx_reg)
    Enum.flat_map(cmds, &emit_bs_match_cmd(&1, ctx, fail))
  end

  defp emit_insn({:bs_get_position, ctx_reg, dst, _live}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.member(emit_val(ctx_reg), "bitPos")))]
  end

  defp emit_insn({:bs_set_position, ctx_reg, pos_reg}, _, _, _) do
    [E.expr_stmt(E.assign(E.member(emit_val(ctx_reg), "bitPos"), emit_val(pos_reg)))]
  end

  defp emit_insn({:bs_get_tail, ctx_reg, dst, _live}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("bsGetTail", [emit_val(ctx_reg)])))]
  end

  defp emit_insn({:bs_create_bin, {:f, fail}, _heap, _live, _unit, dst, {:list, segs}}, _, _, _) do
    call_expr = rt_call("bsCreateBin", [E.array(parse_bs_segments(segs))])
    assign_stmt = E.expr_stmt(E.assign(emit_dst(dst), call_expr))

    if fail == 0 do
      [assign_stmt]
    else
      [E.try_stmt([assign_stmt], jump_to(fail))]
    end
  end

  # ---- Try / Catch / Stacktrace ----

  defp emit_insn({:try, reg, {:f, handler_lbl}}, _, _, _) do
    [
      E.expr_stmt(E.assign(emit_dst(reg), E.lit(handler_lbl))),
      E.expr_stmt(E.call(E.member(E.id("_cs"), "push"), [E.lit(handler_lbl)]))
    ]
  end

  defp emit_insn({:try_end, _reg}, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("_cs"), "pop"), []))]
  end

  defp emit_insn({:try_case, _reg}, _, _, _) do
    [E.expr_stmt(E.assign(E.id("_caught"), E.lit(false)))]
  end

  defp emit_insn({:try_case_end, val}, _, _, _) do
    v = emit_val(val)

    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("tuple", [rt_call("atom", [E.lit("try_clause")]), v]),
          E.binary("+", E.lit("try_clause: "), rt_call("formatTerm", [v]))
        ])
      )
    ]
  end

  defp emit_insn({:catch, reg, {:f, handler_lbl}}, _, _, _) do
    [
      E.expr_stmt(E.assign(emit_dst(reg), E.lit(handler_lbl))),
      E.expr_stmt(E.call(E.member(E.id("_cs"), "push"), [E.lit(handler_lbl)]))
    ]
  end

  defp emit_insn({:catch_end, _reg}, _, _, _) do
    [
      E.if_stmt(
        E.id("_caught"),
        [
          E.expr_stmt(E.assign(E.id("_caught"), E.lit(false))),
          E.if_stmt(
            E.binary("===", E.member(x_reg(0), "name"), E.lit("throw")),
            [E.expr_stmt(E.assign(x_reg(0), x_reg(1)))],
            E.if_stmt(
              E.binary("===", E.member(x_reg(0), "name"), E.lit("exit")),
              [
                E.expr_stmt(
                  E.assign(
                    x_reg(0),
                    rt_call("tuple", [rt_call("atom", [E.lit("EXIT")]), x_reg(1)])
                  )
                )
              ],
              [
                E.expr_stmt(
                  E.assign(
                    x_reg(0),
                    rt_call("tuple", [
                      rt_call("atom", [E.lit("EXIT")]),
                      rt_call("tuple", [x_reg(1), rt_id("NIL")])
                    ])
                  )
                )
              ]
            )
          )
        ],
        [E.expr_stmt(E.call(E.member(E.id("_cs"), "pop"), []))]
      )
    ]
  end

  defp emit_insn(:build_stacktrace, _, _, _) do
    # Convert raw exception in x[0] to BEAM stacktrace list (empty list if none)
    [
      E.expr_stmt(
        E.assign(
          x_reg(0),
          E.conditional(
            E.logical(
              "&&",
              E.binary("instanceof", x_reg(0), rt_id("BeamError")),
              E.member(x_reg(0), "stacktrace")
            ),
            E.member(x_reg(0), "stacktrace"),
            rt_id("NIL")
          )
        )
      )
    ]
  end

  defp emit_insn(:raw_raise, _, _, _) do
    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          x_reg(1),
          E.binary("+", E.lit("BEAM raise: "), rt_call("formatTerm", [x_reg(1)])),
          E.conditional(rt_call("isAtom", [x_reg(0)]), E.member(x_reg(0), "name"), E.lit("error")),
          x_reg(2)
        ])
      )
    ]
  end

  # ---- Error instructions ----

  defp emit_insn({:badmatch, val}, _, _, _) do
    v = emit_val(val)

    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("tuple", [rt_call("atom", [E.lit("badmatch")]), v]),
          E.binary("+", E.lit("badmatch: "), rt_call("formatTerm", [v]))
        ])
      )
    ]
  end

  defp emit_insn({:case_end, val}, _, _, _) do
    v = emit_val(val)

    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("tuple", [rt_call("atom", [E.lit("case_clause")]), v]),
          E.binary("+", E.lit("case_clause: "), rt_call("formatTerm", [v]))
        ])
      )
    ]
  end

  defp emit_insn({:badrecord, val}, _, _, _) do
    v = emit_val(val)

    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("tuple", [rt_call("atom", [E.lit("badrecord")]), v]),
          E.binary("+", E.lit("badrecord: "), rt_call("formatTerm", [v]))
        ])
      )
    ]
  end

  defp emit_insn(:if_end, _, _, _) do
    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("atom", [E.lit("if_clause")]),
          E.lit("if_clause")
        ])
      )
    ]
  end

  defp emit_insn(other, mod_name, fun_name, arity) do
    raise "Unsupported BEAM instruction in #{mod_name}.#{fun_name}/#{arity}: #{inspect(other)}"
  end

  # ---- Helpers ----

  defp rt_id(name), do: E.id(name)
  defp rt_call(name, args), do: E.call(E.id(name), args)
  defp pure_rt_call(name, args), do: E.pure_call(E.id(name), args)
  defp x_reg(i), do: E.id("x#{i}")
  defp y_reg(i), do: E.id("y#{i}")
  defp fr_reg(i), do: E.id("fr#{i}")

  defp jump_to(lbl) do
    [E.expr_stmt(E.assign(E.id("pc"), E.lit(lbl))), E.continue_stmt()]
  end

  defp vm_tail_call(mod, fun, arity) do
    E.return_stmt(rt_call("tailCall", [E.lit(mod), E.lit(fun), E.lit(arity), emit_x_args(arity)]))
  end

  defp emit_test_cond(:is_eq_exact, [a, b]), do: rt_call("eqExact", [emit_val(a), emit_val(b)])
  defp emit_test_cond(:is_ne_exact, [a, b]), do: E.unary("!", rt_call("eqExact", [emit_val(a), emit_val(b)]))
  defp emit_test_cond(:is_eq, [a, b]), do: rt_call("eq", [emit_val(a), emit_val(b)])
  defp emit_test_cond(:is_ne, [a, b]), do: E.unary("!", rt_call("eq", [emit_val(a), emit_val(b)]))
  defp emit_test_cond(:is_lt, [a, b]), do: E.binary("<", rt_call("compareTerm", [emit_val(a), emit_val(b)]), E.lit(0))
  defp emit_test_cond(:is_ge, [a, b]), do: E.binary(">=", rt_call("compareTerm", [emit_val(a), emit_val(b)]), E.lit(0))
  defp emit_test_cond(:is_atom, [a]), do: rt_call("isAtom", [emit_val(a)])
  defp emit_test_cond(:is_boolean, [a]), do: rt_call("isBoolean", [emit_val(a)])
  defp emit_test_cond(:is_integer, [a]), do: rt_call("isInteger", [emit_val(a)])
  defp emit_test_cond(:is_float, [a]), do: rt_call("isFloat", [emit_val(a)])
  defp emit_test_cond(:is_number, [a]), do: rt_call("isNumber", [emit_val(a)])
  defp emit_test_cond(:is_tuple, [a]), do: rt_call("isTuple", [emit_val(a)])

  defp emit_test_cond(:test_arity, [a, n]) do
    v = emit_val(a)
    E.logical("&&", rt_call("isTuple", [v]), E.binary("===", E.member(E.member(v, "elements"), "length"), E.lit(n)))
  end

  defp emit_test_cond(:is_tagged_tuple, [a, n, tag]) do
    v = emit_val(a)

    E.logical(
      "&&",
      E.logical("&&", rt_call("isTuple", [v]), E.binary("===", E.member(E.member(v, "elements"), "length"), E.lit(n))),
      rt_call("eqExact", [E.index(E.member(v, "elements"), E.lit(0)), emit_val(tag)])
    )
  end

  defp emit_test_cond(:is_nil, [a]), do: rt_call("isNil", [emit_val(a)])
  defp emit_test_cond(:is_nonempty_list, [a]), do: rt_call("isCons", [emit_val(a)])
  defp emit_test_cond(:is_list, [a]), do: rt_call("isList", [emit_val(a)])
  defp emit_test_cond(:is_binary, [a]), do: rt_call("isBinary", [emit_val(a)])
  defp emit_test_cond(:is_bitstring, [a]), do: rt_call("isBitstring", [emit_val(a)])
  defp emit_test_cond(:is_bitstr, [a]), do: rt_call("isBitstring", [emit_val(a)])
  defp emit_test_cond(:is_map, [a]), do: rt_call("isMap", [emit_val(a)])
  defp emit_test_cond(:is_pid, [a]), do: rt_call("isPid", [emit_val(a)])
  defp emit_test_cond(:is_port, [a]), do: rt_call("isPort", [emit_val(a)])
  defp emit_test_cond(:is_reference, [a]), do: rt_call("isRef", [emit_val(a)])
  defp emit_test_cond(:is_function, [a]), do: rt_call("isFun", [emit_val(a)])

  defp emit_test_cond(:is_function2, [a, n]) do
    v = emit_val(a)
    E.logical("&&", rt_call("isFun", [v]), E.binary("===", E.member(v, "arity"), E.call(E.id("Number"), [emit_val(n)])))
  end

  defp emit_test_cond(:has_map_fields, [m | keys]) do
    mv = emit_val(m)

    Enum.reduce(keys, rt_call("isMap", [mv]), fn k, acc ->
      E.logical("&&", acc, rt_call("mapHasKey", [mv, emit_val(k)]))
    end)
  end

  defp emit_test_cond(:bs_test_tail2, [ctx_reg, bits]) do
    ctx = emit_val(ctx_reg)
    rem_bits = E.binary("-", E.member(ctx, "bitLength"), E.member(ctx, "bitPos"))
    E.binary("===", rem_bits, E.lit(bits))
  end

  defp emit_test_cond(:bs_match_string, [ctx_reg, bits, {:string, str}]) do
    bin_id = hoist_binary_literal(to_raw_binary(str))
    rt_call("bsMatchBytes", [emit_val(ctx_reg), E.member(bin_id, "bytes"), E.lit(bits)])
  end

  defp emit_test_cond(:bs_skip_utf8, [ctx_reg, _live, _flags]) do
    E.binary("!==", rt_call("bsReadUtf8", [emit_val(ctx_reg)]), E.lit(:null))
  end

  defp emit_test_cond(:bs_skip_utf16, [ctx_reg, _live, flags]) do
    {_signed, little} = parse_field_flags(flags)
    E.binary("!==", rt_call("bsReadUtf16", [emit_val(ctx_reg), E.lit(little)]), E.lit(:null))
  end

  defp emit_test_cond(:bs_skip_utf32, [ctx_reg, _live, flags]) do
    {_signed, little} = parse_field_flags(flags)
    E.binary("!==", rt_call("bsReadUtf32", [emit_val(ctx_reg), E.lit(little)]), E.lit(:null))
  end

  defp emit_test_cond(pred, args) do
    raise "Unsupported BEAM test predicate #{inspect(pred)} with args #{inspect(args)}"
  end

  defp parse_field_flags({:field_flags, list}) when is_list(list) do
    {:signed in list, :little in list}
  end

  defp parse_field_flags({:literal, list}) when is_list(list) do
    {:signed in list, :little in list}
  end

  defp parse_field_flags(_), do: {false, false}

  defp bs_bits_expr({:integer, n}, unit), do: E.lit(n * unit)

  defp bs_bits_expr(size_reg, unit) do
    E.binary("*", E.call(E.id("Number"), [emit_val(size_reg)]), E.lit(unit))
  end

  defp to_raw_binary(bin) when is_binary(bin), do: bin
  defp to_raw_binary(list) when is_list(list), do: :erlang.list_to_binary(list)

  defp emit_bs_match_cmd({:ensure_at_least, bits, unit}, ctx, fail) do
    rem_bits = E.binary("-", E.member(ctx, "bitLength"), E.member(ctx, "bitPos"))

    base = [E.if_stmt(E.binary("<", rem_bits, E.lit(bits)), jump_to(fail))]

    if unit > 1 do
      base ++
        [
          E.if_stmt(
            E.binary("!==", E.binary("%", E.binary("-", rem_bits, E.lit(bits)), E.lit(unit)), E.lit(0)),
            jump_to(fail)
          )
        ]
    else
      base
    end
  end

  defp emit_bs_match_cmd({:ensure_exactly, bits}, ctx, fail) do
    rem_bits = E.binary("-", E.member(ctx, "bitLength"), E.member(ctx, "bitPos"))
    [E.if_stmt(E.binary("!==", rem_bits, E.lit(bits)), jump_to(fail))]
  end

  defp emit_bs_match_cmd({:integer, _live, flags, bits, unit, dst}, ctx, fail) do
    total_bits = bits * unit
    {signed, little} = parse_field_flags(flags)

    [
      E.block([
        E.var_decl(
          "const",
          "_bi",
          rt_call("bsReadInt", [ctx, E.lit(total_bits), E.lit(signed), E.lit(little)])
        ),
        E.if_stmt(E.binary("===", E.id("_bi"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bi")))
      ])
    ]
  end

  defp emit_bs_match_cmd({:binary, _live, _flags, size, unit, dst}, ctx, fail) do
    total_bits = size * unit

    [
      E.block([
        E.var_decl("const", "_bb", rt_call("bsReadBinary", [ctx, E.lit(total_bits)])),
        E.if_stmt(E.binary("===", E.id("_bb"), E.lit(:null)), jump_to(fail)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_bb")))
      ])
    ]
  end

  defp emit_bs_match_cmd({op, _live, bits, expected}, ctx, fail) when op in [:==, :"=:="] do
    [
      E.if_stmt(
        E.unary("!", rt_call("bsMatchEq", [ctx, E.lit(bits), E.lit(expected)])),
        jump_to(fail)
      )
    ]
  end

  defp emit_bs_match_cmd({:string, _live, str}, ctx, fail) do
    bin_id = hoist_binary_literal(to_raw_binary(str))

    [
      E.if_stmt(
        E.unary("!", rt_call("bsMatchBytes", [ctx, E.member(bin_id, "bytes")])),
        jump_to(fail)
      )
    ]
  end

  defp emit_bs_match_cmd({:skip, bits}, ctx, _fail) do
    [E.expr_stmt(E.assign(E.member(ctx, "bitPos"), E.binary("+", E.member(ctx, "bitPos"), E.lit(bits))))]
  end

  defp emit_bs_match_cmd({:get_tail, _live, _unit, dst}, ctx, _fail) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("bsGetTail", [ctx])))]
  end

  defp emit_bs_match_cmd(other, _ctx, _fail) do
    raise "Unsupported bs_match command: #{inspect(other)}"
  end

  defp parse_bs_segments([]), do: []

  defp parse_bs_segments([{:atom, :string}, _idx, _unit, _flags, {:string, str}, _size | rest]) do
    bin_id = hoist_binary_literal(to_raw_binary(str))

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("bytes")),
        E.prop(E.id("value"), E.member(bin_id, "bytes"))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :binary}, _idx, unit, _flags, src, size | rest]) do
    size_prop =
      case size do
        {:atom, :all} ->
          [E.prop(E.id("size"), E.lit("all"))]

        {:integer, n} ->
          [E.prop(E.id("size"), E.lit(n * unit))]

        _ ->
          [E.prop(E.id("size"), E.binary("*", E.call(E.id("Number"), [emit_val(size)]), E.lit(unit)))]
      end

    seg =
      E.object(
        [
          E.prop(E.id("type"), E.lit("binary")),
          E.prop(E.id("value"), emit_val(src))
        ] ++ size_prop
      )

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, append_type}, _idx, _unit, _flags, src, _size | rest])
       when append_type in [:append, :private_append] do
    seg =
      E.object([
        E.prop(E.id("type"), E.lit("append")),
        E.prop(E.id("value"), emit_val(src))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :utf8}, _idx, _unit, _flags, src, _size | rest]) do
    seg =
      E.object([
        E.prop(E.id("type"), E.lit("utf8")),
        E.prop(E.id("value"), emit_val(src))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :utf16}, _idx, _unit, flags, src, _size | rest]) do
    {_signed, little} = parse_field_flags(flags)

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("utf16")),
        E.prop(E.id("value"), emit_val(src)),
        E.prop(E.id("little"), E.lit(little))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :utf32}, _idx, _unit, flags, src, _size | rest]) do
    {_signed, little} = parse_field_flags(flags)

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("utf32")),
        E.prop(E.id("value"), emit_val(src)),
        E.prop(E.id("little"), E.lit(little))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :integer}, _idx, unit, flags, src, size | rest]) do
    {signed, little} = parse_field_flags(flags)

    size_expr =
      case size do
        {:integer, n} -> E.lit(n * unit)
        _ -> E.binary("*", E.call(E.id("Number"), [emit_val(size)]), E.lit(unit))
      end

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("integer")),
        E.prop(E.id("value"), emit_val(src)),
        E.prop(E.id("size"), size_expr),
        E.prop(E.id("signed"), E.lit(signed)),
        E.prop(E.id("little"), E.lit(little))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :float}, _idx, unit, flags, src, size | rest]) do
    {_signed, little} = parse_field_flags(flags)

    size_expr =
      case size do
        {:integer, n} -> E.lit(n * unit)
        _ -> E.binary("*", E.call(E.id("Number"), [emit_val(size)]), E.lit(unit))
      end

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("float")),
        E.prop(E.id("value"), emit_val(src)),
        E.prop(E.id("size"), size_expr),
        E.prop(E.id("little"), E.lit(little))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments(other) do
    raise "Unsupported bs_create_bin segment: #{inspect(other)}"
  end

  defp fail_or_throw_term(0, reason_expr) do
    [E.throw_stmt(E.new_expr(rt_id("BeamError"), [reason_expr]))]
  end

  defp fail_or_throw_term(fail, _reason_expr), do: jump_to(fail)

  defp emit_x_args(0), do: E.array([])
  defp emit_x_args(arity), do: E.array(Enum.map(0..(arity - 1), &x_reg/1))

  defp emit_dst({:tr, reg, _type}), do: emit_dst(reg)
  defp emit_dst({:x, i}), do: x_reg(i)
  defp emit_dst({:y, i}), do: y_reg(i)
  defp emit_dst({:fr, i}), do: fr_reg(i)

  defp emit_val({:tr, reg, _type}), do: emit_val(reg)
  defp emit_val({:x, i}), do: x_reg(i)
  defp emit_val({:y, i}), do: y_reg(i)
  defp emit_val({:fr, i}), do: fr_reg(i)
  defp emit_val(nil), do: rt_id("NIL")
  defp emit_val({:integer, n}), do: E.lit(n)
  defp emit_val({:float, f}), do: hoist_float_literal(f)
  defp emit_val({:atom, a}), do: hoist_atom_literal(a)
  defp emit_val({:literal, term}), do: hoist_literal_term(term)
  defp emit_val(n) when is_integer(n), do: E.lit(n)

  defp hoist_literal(key, builder_fn) do
    case Process.get(:beam_js_aot_lits) do
      nil ->
        builder_fn.()

      {map, _list} ->
        case Map.get(map, key) do
          nil ->
            init_ast = builder_fn.()
            {map2, list2} = Process.get(:beam_js_aot_lits)

            case Map.get(map2, key) do
              nil ->
                id = "_L#{map_size(map2)}"
                decl = E.var_decl("const", id, init_ast)
                Process.put(:beam_js_aot_lits, {Map.put(map2, key, id), [decl | list2]})
                E.id(id)

              existing_id ->
                E.id(existing_id)
            end

          existing_id ->
            E.id(existing_id)
        end
    end
  end

  defp hoist_atom_literal(a) when is_atom(a) do
    hoist_literal({:atom, a}, fn -> pure_rt_call("atom", [E.lit(Atom.to_string(a))]) end)
  end

  defp hoist_float_literal(f) when is_float(f) do
    hoist_literal({:float, <<f::float-64>>}, fn -> emit_pure_float_literal(f) end)
  end

  defp hoist_binary_literal(bin) when is_binary(bin) do
    hoist_literal({:lit, :erlang.term_to_binary(bin, [:deterministic])}, fn ->
      emit_pure_binary_literal(bin)
    end)
  end

  defp hoist_literal_term(n) when is_integer(n), do: E.lit(n)
  defp hoist_literal_term([]), do: rt_id("NIL")
  defp hoist_literal_term(a) when is_atom(a), do: hoist_atom_literal(a)
  defp hoist_literal_term(f) when is_float(f), do: hoist_float_literal(f)

  defp hoist_literal_term(term) do
    hoist_literal({:lit, :erlang.term_to_binary(term, [:deterministic])}, fn ->
      emit_pure_literal(term)
    end)
  end

  defp emit_pure_float_literal(f) when is_float(f) do
    # Preserve IEEE-754 negative zero (-0.0)
    if <<f::float-64>> == <<-0.0::float-64>> do
      pure_rt_call("float", [E.unary("-", E.lit(0.0))])
    else
      pure_rt_call("float", [E.lit(f)])
    end
  end

  defp emit_pure_binary_literal(<<>>), do: pure_rt_call("binary", [E.array([])])

  defp emit_pure_binary_literal(bin) when is_binary(bin) do
    cond do
      String.valid?(bin) and String.printable?(bin) ->
        pure_rt_call("binaryFromString", [E.lit(bin)])

      byte_size(bin) > 16 ->
        pure_rt_call("binaryFromBase64", [E.lit(Base.encode64(bin))])

      true ->
        bytes = bin |> :binary.bin_to_list() |> Enum.map(&E.lit/1)
        pure_rt_call("binary", [E.array(bytes)])
    end
  end

  defp emit_pure_literal(n) when is_integer(n), do: E.lit(n)
  defp emit_pure_literal(f) when is_float(f), do: emit_pure_float_literal(f)
  defp emit_pure_literal(a) when is_atom(a), do: pure_rt_call("atom", [E.lit(Atom.to_string(a))])
  defp emit_pure_literal([]), do: rt_id("NIL")
  defp emit_pure_literal([h | t]), do: pure_rt_call("cons", [emit_pure_literal(h), emit_pure_literal(t)])

  defp emit_pure_literal(tuple) when is_tuple(tuple) do
    pure_rt_call("tuple", tuple |> Tuple.to_list() |> Enum.map(&emit_pure_literal/1))
  end

  defp emit_pure_literal(bin) when is_binary(bin), do: emit_pure_binary_literal(bin)

  defp emit_pure_literal(bs) when is_bitstring(bs) do
    bits = bit_size(bs)
    pad = rem(8 - rem(bits, 8), 8)
    padded = <<bs::bitstring, 0::size(pad)>>

    bytes_expr =
      if byte_size(padded) > 16 do
        E.member(pure_rt_call("binaryFromBase64", [E.lit(Base.encode64(padded))]), "bytes")
      else
        E.array(padded |> :binary.bin_to_list() |> Enum.map(&E.lit/1))
      end

    pure_rt_call("bitstring", [bytes_expr, E.lit(bits)])
  end

  defp emit_pure_literal(map) when is_map(map) do
    entries =
      map
      |> Map.to_list()
      |> Enum.map(fn {k, v} -> E.array([emit_pure_literal(k), emit_pure_literal(v)]) end)

    pure_rt_call("beamMap", [E.array(entries)])
  end

  defp emit_pure_literal(fun) when is_function(fun) do
    info = Function.info(fun)

    pure_rt_call("makeFun", [
      E.lit(Atom.to_string(info[:module])),
      E.lit(Atom.to_string(info[:name])),
      E.lit(info[:arity]),
      E.array([]),
      E.lit(info[:type] == :external)
    ])
  end
end
