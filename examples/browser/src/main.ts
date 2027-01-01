import { createVM, registerJsFfi } from "@beam-js/runtime";
import { start } from "./app.mjs";

const vm = createVM();
registerJsFfi(vm);
void start(vm);
