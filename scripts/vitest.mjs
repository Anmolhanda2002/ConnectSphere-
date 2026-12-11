// Starts Vitest from a working directory whose drive letter is upper-case.
// On Windows, a lower-case drive (`e:\` — VS Code's default) makes Vitest load
// its runner twice and every suite fails with "failed to find the runner".
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const require = createRequire(path.join(cwd, "package.json"));
const cli = path.join(path.dirname(require.resolve("vitest/package.json")), "vitest.mjs");

const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { cwd, stdio: "inherit" });
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
