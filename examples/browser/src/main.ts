import { createMinimalVM } from "@beam-js/runtime";
import { start } from "./app.ast.json";

const vm = createMinimalVM();
void start(vm);
