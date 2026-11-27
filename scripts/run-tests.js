"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const DEFAULT_CLUSTER_REPO = "/home/tekjanson/Documents/Code/android-server-cluster-setup";

const LOCAL_ONLY_FLAGS = new Set([
  "--headed",
  "--debug",
  "--ui",
  "--list",
  "--shard",
  "--update-snapshots",
  "-u",
  "--project",
  "--trace",
  "--repeat-each",
  "--retries",
  "--grep-invert",
]);

function isPocketCloudAgy(env = process.env) {
  if (env.POCKET_CLOUD_AGY === "1") return true;
  return (
    env.NODE_PLATFORM === "linux" &&
    env.SERVICE_MANAGER === "systemd-user" &&
    env.BRIDGE_ENABLED === "0"
  );
}

function resolveClusterCtlPath(env = process.env) {
  const repoRoot = env.POCKET_CLOUD_CLUSTER_REPO || DEFAULT_CLUSTER_REPO;
  return path.join(repoRoot, "controller", "clusterctl.js");
}

function buildLocalArgs(argv) {
  const out = [];
  for (const arg of argv) {
    if (arg === "--e2e-only") out.push("--ignore-pattern", "unit-*");
    else out.push(arg);
  }
  return out;
}

function splitFlagValue(arg) {
  const eq = arg.indexOf("=");
  if (eq < 0) return [arg, null];
  return [arg.slice(0, eq), arg.slice(eq + 1)];
}

function decideTestRoute(argv = [], env = process.env, clusterCtlExists = null) {
  const clusterCtlPath = resolveClusterCtlPath(env);
  const exists = clusterCtlExists !== null ? Boolean(clusterCtlExists) : fs.existsSync(clusterCtlPath);
  const localArgs = ["playwright", "test", "--config", "tests/playwright.config.js", ...buildLocalArgs(argv)];

  if (!isPocketCloudAgy(env)) {
    return { mode: "local", command: "npx", args: localArgs, reason: "not_pocket_cloud_agy" };
  }
  if (env.WAYMARK_E2E_LOCAL_ONLY === "1") {
    return { mode: "local", command: "npx", args: localArgs, reason: "local_override" };
  }
  if (env.CI) {
    return { mode: "local", command: "npx", args: localArgs, reason: "ci_env" };
  }
  if (!exists) {
    return { mode: "local", command: "npx", args: localArgs, reason: "clusterctl_missing" };
  }

  const clusterArgs = [clusterCtlPath, "e2e", "run", "--repo", ROOT];
  let passthroughSpecsOnly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === "--") {
      passthroughSpecsOnly = true;
      continue;
    }
    if (passthroughSpecsOnly || !raw.startsWith("-")) {
      clusterArgs.push(raw);
      continue;
    }

    const [flag, eqVal] = splitFlagValue(raw);
    if (LOCAL_ONLY_FLAGS.has(flag)) {
      return { mode: "local", command: "npx", args: localArgs, reason: `local_only_flag:${flag}` };
    }

    if (flag === "--e2e-only") {
      clusterArgs.push("--e2e-only");
      continue;
    }
    if (flag === "--phones-only" || flag === "--changed" || flag === "--no-merge" || flag === "--json") {
      clusterArgs.push(flag);
      continue;
    }
    if (flag === "--ignore-pattern") {
      const val = eqVal !== null ? eqVal : argv[++i];
      if (val === "unit-*") {
        clusterArgs.push("--e2e-only");
        continue;
      }
      return { mode: "local", command: "npx", args: localArgs, reason: "unsupported_ignore_pattern" };
    }
    if (flag === "-g" || flag === "--grep") {
      const val = eqVal !== null ? eqVal : argv[++i];
      if (!val) return { mode: "local", command: "npx", args: localArgs, reason: "missing_grep_arg" };
      clusterArgs.push("--grep", val);
      continue;
    }
    if (flag === "--workers" || flag === "-j") {
      const val = eqVal !== null ? eqVal : argv[++i];
      if (!val) return { mode: "local", command: "npx", args: localArgs, reason: "missing_workers_arg" };
      clusterArgs.push("--local-workers", val);
      continue;
    }
    if (flag === "--nodes" || flag === "--max-temp" || flag === "--min-ram-mb") {
      const val = eqVal !== null ? eqVal : argv[++i];
      if (!val) return { mode: "local", command: "npx", args: localArgs, reason: `missing_${flag}_arg` };
      clusterArgs.push(flag, val);
      continue;
    }

    return { mode: "local", command: "npx", args: localArgs, reason: `unknown_flag:${flag}` };
  }

  return {
    mode: "cluster",
    command: process.execPath,
    args: clusterArgs,
    reason: "pocket_cloud_agy",
  };
}

function buildChildEnv(env = process.env) {
  const childEnv = { ...env, WAYMARK_LOCAL: env.WAYMARK_LOCAL || "true" };
  if (isPocketCloudAgy(env) && (childEnv.PORT === "8080" || childEnv.PORT === "8088")) {
    delete childEnv.PORT;
  }
  return childEnv;
}

function main() {
  const route = decideTestRoute(process.argv.slice(2), process.env);
  if (route.mode === "cluster") {
    console.log("[waymark] Pocket Cloud AGY detected -> using distributed E2E runner (override: WAYMARK_E2E_LOCAL_ONLY=1 or npm run test:local)");
  }
  const result = spawnSync(route.command, route.args, {
    cwd: ROOT,
    stdio: "inherit",
    env: buildChildEnv(process.env),
  });
  process.exit(result.status === null ? 1 : result.status);
}

if (require.main === module) {
  main();
}

module.exports = {
  isPocketCloudAgy,
  resolveClusterCtlPath,
  decideTestRoute,
  buildChildEnv,
};
