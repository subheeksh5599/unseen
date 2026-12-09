import { loadConfig, ConfigError } from "./config.ts";
import { createApp } from "./server.ts";

let cfg;
try {
  cfg = loadConfig();
} catch (e) {
  if (e instanceof ConfigError) {
    console.error(`[relayer] config: ${e.message}. See apps/relayer/.env.example.`);
    process.exit(1);
  }
  throw e;
}

createApp(cfg).listen(cfg.port, () => {
  console.log(`[relayer] listening on :${cfg.port}  chain=${cfg.chainId}  unseenPay=${cfg.unseenPay}`);
});
