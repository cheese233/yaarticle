import { createVM } from "@beam-js/runtime";
import { start } from "./app.ast.json";

const vm = createVM();
void start(vm);
