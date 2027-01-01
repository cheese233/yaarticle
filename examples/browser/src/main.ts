import { createVM } from "@beam-js/runtime";
import { start } from "./app.mjs";

const vm = createVM();
void start(vm);
