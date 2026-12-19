// Keep custom Tauri flags available. On macOS the default build produces
// the same verified installer as npm run build:dmg.
const args = process.argv.slice(2);
if (process.platform === "darwin" && args.length === 0) {
  require("node:child_process").execFileSync("bash", ["scripts/build-dmg.sh"], { stdio: "inherit" });
} else {
  require("@tauri-apps/cli").run(["build", ...args]).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
