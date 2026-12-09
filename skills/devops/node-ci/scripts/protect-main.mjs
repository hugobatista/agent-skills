#!/usr/bin/env node
// Applies the default branch protection rule used by this skill.
//
// Usage:
//   node scripts/protect-main.mjs --repo owner/name --checks lint,test [--branch main] [--dry-run]
//
// Requires gh CLI authenticated with admin access to the repository.

import { spawnSync } from "node:child_process"

const GITHUB_ACTIONS_APP_ID = 15368

const USAGE = `Usage: node protect-main.mjs --repo <owner>/<repo> --checks <check[,check...]> [--branch <name>] [--dry-run]

Applies branch protection to the default branch:
  - required status checks from GitHub Actions (strict)
  - signed commits
  - force pushes and deletions blocked

Requires gh CLI authenticated with admin access to the repository.`

const argv = process.argv.slice(2)
const options = { dryRun: false }

for (let index = 0; index < argv.length; index += 1) {
  const argument = argv[index]
  switch (argument) {
    case "--repo":
      options.repo = argv[++index]
      break
    case "--branch":
      options.branch = argv[++index]
      break
    case "--checks":
      options.checks = argv[++index]
      break
    case "--dry-run":
      options.dryRun = true
      break
    case "--help":
    case "-h":
      console.log(USAGE)
      process.exit(0)
    default:
      fail(`unknown argument: ${argument}`)
  }
}

if (!options.repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(options.repo)) {
  fail("--repo must be owner/name")
}
if (!options.checks) {
  fail("--checks is required")
}
const checks = options.checks
  .split(",")
  .map((check) => check.trim())
  .filter(Boolean)
if (checks.length === 0) {
  fail("--checks must list at least one check")
}
if (new Set(checks).size !== checks.length) {
  fail("--checks contains duplicates")
}

function fail(message, code = 2) {
  console.error(`protect-main: ${message}`)
  process.exit(code)
}

function gh(args, input) {
  const result = spawnSync("gh", args, { encoding: "utf8", input })
  if (result.error) {
    fail(`could not run gh: ${result.error.message}`)
  }
  return result
}

function httpStatus(result) {
  const match = `${result.stderr}`.match(/\(HTTP (\d{3})\)/)
  return match ? Number(match[1]) : null
}

function apiMessage(result) {
  const body = `${result.stdout}`.trim()
  if (body.startsWith("{")) {
    try {
      const parsed = JSON.parse(body)
      if (parsed.message) {
        return parsed.message
      }
    } catch {
      // Fall through to the stderr form.
    }
  }
  return `${result.stderr}`
    .replace(/^gh: /, "")
    .replace(/ \(HTTP \d{3}\)\s*$/, "")
    .trim()
}

function api(path, { method = "GET", body } = {}) {
  const args = ["api", "-X", method, path, "-H", "Accept: application/vnd.github+json"]
  if (body !== undefined) {
    args.push("--input", "-")
  }
  return gh(args, body === undefined ? undefined : `${JSON.stringify(body)}\n`)
}

const repoResult = api(`repos/${options.repo}`)
if (repoResult.status !== 0) {
  if (httpStatus(repoResult) === 404) {
    fail(`repository ${options.repo} not found. Run this after the first push.`)
  }
  fail(`cannot read ${options.repo}: ${apiMessage(repoResult)}`)
}

const repository = JSON.parse(repoResult.stdout)
if (repository.archived) {
  fail(`${options.repo} is archived`)
}
const branch = options.branch || repository.default_branch
if (!branch) {
  fail(`cannot resolve the default branch of ${options.repo}`)
}

const protectionPath = `repos/${options.repo}/branches/${encodeURIComponent(branch)}/protection`
const payload = {
  required_status_checks: {
    strict: true,
    checks: checks.map((context) => ({ context, app_id: GITHUB_ACTIONS_APP_ID })),
  },
  enforce_admins: false,
  required_pull_request_reviews: null,
  restrictions: null,
  required_linear_history: false,
  allow_force_pushes: false,
  allow_deletions: false,
  required_conversation_resolution: false,
}

if (options.dryRun) {
  printRule("Would protect")
  process.exit(0)
}

const putResult = api(protectionPath, { method: "PUT", body: payload })
if (putResult.status !== 0) {
  const message = apiMessage(putResult)
  if (/GitHub Pro|make this repository public/i.test(message)) {
    fail(
      `cannot protect ${options.repo}: private repositories on GitHub Free cannot use branch protection. ` +
        "Make the repository public or upgrade to GitHub Pro.",
    )
  }
  fail(`could not apply protection: ${message}`)
}

const signatureResult = api(`${protectionPath}/required_signatures`, { method: "POST" })
if (signatureResult.status !== 0) {
  fail(`could not require signed commits: ${apiMessage(signatureResult)}`)
}

const readResult = api(protectionPath)
if (readResult.status !== 0) {
  fail(`could not read back protection: ${apiMessage(readResult)}`)
}

const protection = JSON.parse(readResult.stdout)
const appliedChecks =
  protection.required_status_checks?.checks?.map((check) => check.context) ??
  protection.required_status_checks?.contexts ??
  []

console.log(`Protected ${options.repo} (${branch})`)
console.log(
  `  required checks: ${appliedChecks.join(", ") || "(none)"}` +
    `${protection.required_status_checks?.strict ? " (strict)" : ""}`,
)
console.log(`  signed commits: ${protection.required_signatures?.enabled ? "required" : "not required"}`)
console.log(`  force pushes: ${protection.allow_force_pushes?.enabled ? "allowed" : "blocked"}`)
console.log(`  deletions: ${protection.allow_deletions?.enabled ? "allowed" : "blocked"}`)
console.log(`  admin bypass: ${protection.enforce_admins?.enabled ? "blocked" : "allowed"}`)

function printRule(prefix) {
  console.log(`${prefix} ${options.repo} (${branch})`)
  console.log(`  required checks: ${checks.join(", ")} (strict)`)
  console.log("  signed commits: required")
  console.log("  force pushes: blocked")
  console.log("  deletions: blocked")
  console.log("  admin bypass: allowed")
}
