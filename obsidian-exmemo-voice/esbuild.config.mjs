import esbuild from "esbuild";
import process from "node:process";
import { builtinModules } from "node:module";

const production = process.argv[2] === "production";

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  outfile: "main.js",
  external: [
    "obsidian",
    "electron",
    ...getBuiltinModules(),
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  minify: production,
});

function getBuiltinModules() {
  return [
    ...builtinModules,
    ...builtinModules.map((name) => `node:${name}`),
  ];
}

if (production) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
