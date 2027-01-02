defmodule BeamJS.ESTree do
  @moduledoc """
  Pure Elixir constructors for standard ESTree JavaScript AST nodes.
  Can be serialized directly to JSON via OTP `:json.encode/1` and consumed by
  ESTree code generators / Rollup / Vite / esbuild plugins.
  """

  def program(body), do: %{type: "Program", sourceType: "module", body: body}

  def import_namespace(local_name, source) do
    %{
      type: "ImportDeclaration",
      specifiers: [
        %{type: "ImportNamespaceSpecifier", local: id(local_name)}
      ],
      source: lit(source)
    }
  end

  def import_named(names, source) do
    %{
      type: "ImportDeclaration",
      specifiers:
        Enum.map(names, fn name ->
          %{type: "ImportSpecifier", imported: id(name), local: id(name)}
        end),
      source: lit(source)
    }
  end

  def export_named(decl), do: %{type: "ExportNamedDeclaration", declaration: decl, specifiers: [], source: :null}

  def fn_decl(name, params, body_stmts, async \\ false) do
    %{
      type: "FunctionDeclaration",
      id: id(name),
      params: params,
      body: block(body_stmts),
      async: async,
      generator: false
    }
  end

  def arrow_fn(params, body_stmts, async \\ false) do
    %{
      type: "ArrowFunctionExpression",
      id: :null,
      params: params,
      body: block(body_stmts),
      async: async,
      generator: false,
      expression: false
    }
  end

  def assign_pattern(left, right), do: %{type: "AssignmentPattern", left: left, right: right}

  def block(body), do: %{type: "BlockStatement", body: body}
  def expr_stmt(expr), do: %{type: "ExpressionStatement", expression: expr}
  def return_stmt(arg), do: %{type: "ReturnStatement", argument: arg}
  def throw_stmt(arg), do: %{type: "ThrowStatement", argument: arg}
  def continue_stmt(), do: %{type: "ContinueStatement", label: :null}

  def var_decl(kind, name, init) when is_binary(name) do
    %{
      type: "VariableDeclaration",
      kind: kind,
      declarations: [
        %{type: "VariableDeclarator", id: id(name), init: init}
      ]
    }
  end

  def var_decls(kind, names) when is_list(names) do
    %{
      type: "VariableDeclaration",
      kind: kind,
      declarations:
        Enum.map(names, fn name ->
          %{type: "VariableDeclarator", id: id(name), init: :null}
        end)
    }
  end

  def while_stmt(test_expr, body_stmts) do
    %{type: "WhileStatement", test: test_expr, body: block(body_stmts)}
  end

  def switch_stmt(discriminant, cases) do
    %{type: "SwitchStatement", discriminant: discriminant, cases: cases}
  end

  def switch_case(test_expr, consequent) do
    %{type: "SwitchCase", test: if(test_expr == nil, do: :null, else: test_expr), consequent: consequent}
  end

  def if_stmt(test_expr, consequent, alternate \\ nil) do
    %{
      type: "IfStatement",
      test: test_expr,
      consequent: ensure_stmt(consequent),
      alternate: if(alternate, do: ensure_stmt(alternate), else: :null)
    }
  end

  def try_stmt(try_body, catch_body) do
    %{
      type: "TryStatement",
      block: block(try_body),
      handler: %{
        type: "CatchClause",
        param: :null,
        body: block(catch_body)
      },
      finalizer: :null
    }
  end

  def id(name) when is_binary(name), do: %{type: "Identifier", name: name}

  def lit(val) when is_integer(val) do
    cond do
      val < 0 and val >= -9_007_199_254_740_991 ->
        unary("-", %{type: "Literal", value: -val, raw: Integer.to_string(-val)})

      val >= 0 and val <= 9_007_199_254_740_991 ->
        %{type: "Literal", value: val, raw: Integer.to_string(val)}

      val < 0 ->
        s = Integer.to_string(-val)
        unary("-", %{type: "Literal", value: :null, bigint: s, raw: s <> "n"})

      true ->
        s = Integer.to_string(val)
        %{type: "Literal", value: :null, bigint: s, raw: s <> "n"}
    end
  end

  def lit(val) when is_float(val) do
    if val < 0 do
      unary("-", %{type: "Literal", value: -val, raw: Float.to_string(-val)})
    else
      %{type: "Literal", value: val, raw: Float.to_string(val)}
    end
  end

  def lit(val) when is_binary(val), do: %{type: "Literal", value: val}
  def lit(val) when is_boolean(val), do: %{type: "Literal", value: val}
  def lit(nil), do: %{type: "Literal", value: :null}
  def lit(:null), do: %{type: "Literal", value: :null}

  def array(elements), do: %{type: "ArrayExpression", elements: elements}
  def spread(arg), do: %{type: "SpreadElement", argument: arg}
  def array_pattern(elements), do: %{type: "ArrayPattern", elements: elements}

  def object(props), do: %{type: "ObjectExpression", properties: props}

  def prop(key_expr, val_expr) do
    %{
      type: "Property",
      key: key_expr,
      value: val_expr,
      kind: "init",
      method: false,
      shorthand: false,
      computed: false
    }
  end

  def member(obj, prop_name) when is_binary(prop_name) do
    %{type: "MemberExpression", object: obj, property: id(prop_name), computed: false, optional: false}
  end

  def index(obj, idx_expr) do
    %{type: "MemberExpression", object: obj, property: idx_expr, computed: true, optional: false}
  end

  def call(callee, args) do
    %{type: "CallExpression", callee: callee, arguments: args, optional: false}
  end

  def pure_call(callee, args) do
    %{type: "CallExpression", callee: callee, arguments: args, optional: false, pure: true}
  end

  def new_expr(callee, args) do
    %{type: "NewExpression", callee: callee, arguments: args}
  end

  def await_expr(arg), do: %{type: "AwaitExpression", argument: arg}

  def assign(left, right) do
    %{type: "AssignmentExpression", operator: "=", left: left, right: right}
  end

  def binary(op, left, right) do
    %{type: "BinaryExpression", operator: op, left: left, right: right}
  end

  def logical(op, left, right) do
    %{type: "LogicalExpression", operator: op, left: left, right: right}
  end

  def unary(op, arg) do
    %{type: "UnaryExpression", operator: op, argument: arg, prefix: true}
  end

  def update(op, arg, prefix \\ true) do
    %{type: "UpdateExpression", operator: op, argument: arg, prefix: prefix}
  end

  def conditional(test_expr, consequent, alternate) do
    %{type: "ConditionalExpression", test: test_expr, consequent: consequent, alternate: alternate}
  end

  defp ensure_stmt(stmts) when is_list(stmts), do: block(stmts)
  defp ensure_stmt(stmt), do: stmt
end
