import { runLegacyScan } from "../legacy-scan/index.ts";
import { runCli } from "./commands.ts";

runCli(process.argv.slice(2), { runLegacyScan }).then((code) => {
  process.exitCode = code;
});
