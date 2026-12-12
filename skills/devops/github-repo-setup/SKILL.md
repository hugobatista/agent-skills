---
name: github-repo-setup
description: >-
  Create and configure a GitHub repository: description, topics, notification
  subscription, default-branch protection, and an optional GitHub Sponsors
  button for public repositories. Use when creating a new GitHub repo or
  completing its initial setup.
author: hugobatista
---

# github-repo-setup

Configure a GitHub repository from scratch: create it if it does not exist,
set the "About" description and topics, subscribe to notifications, ask about
the sponsor button for public repositories, and apply the default branch
protection policy.

## Prerequisites

| Requirement | Check | If missing |
|---|---|---|
| `gh` authenticated with admin access to the repository | `gh auth status` | Ask the user to run `gh auth login`; stop |
| Local git repository with at least one commit | `git rev-parse --verify HEAD` | Create the initial commit first |
| Repository exists on GitHub | `gh repo view <owner>/<repo>` | Create it with Step 1 |
| GitHub Sponsors listing (only when the donation button is wanted) | `gh api graphql -f query='query { user(login: "<funding-user>") { hasSponsorsListing } }'` | Skip the donation button and explain why |

## Workflow

### Step 1: Create the repository if it does not exist

Ask the user for the owner and repository name. Check:

```bash
gh repo view <owner>/<repo>
```

- **If it exists**, continue with Step 2.
- **If it does not exist**, ask for visibility and create it:
  - With local code and at least one commit:
    ```bash
    gh repo create <owner>/<repo> --<public|private> --source . --remote origin --push
    ```
  - Empty or scratch project:
    ```bash
    gh repo create <owner>/<repo> --<public|private> --add-readme
    ```
    Then clone it, or add the remote to the local checkout and push.
- Check `git remote -v` before using `--source`; do not overwrite an existing
  `origin` remote.
- Do not publish packages, releases, or container images.

If the repository is empty (no default branch), create an initial commit
before applying branch protection.

### Step 2: Subscribe to notifications

Check the current state first:

```bash
gh api "repos/<owner>/<repo>/subscription" --jq .subscribed 2>/dev/null || echo "not-subscribed"
```

A `404` (shown as `not-subscribed`) means the repository is not watched. If it
is already subscribed, skip this step.

Otherwise ask, with the default already implied:

> Queres subscrever as notificações deste repositório? (default: sim)

If the user accepts, subscribe:

```bash
gh api -X PUT "repos/<owner>/<repo>/subscription" \
  -H "Accept: application/vnd.github+json" \
  -f subscribed=true
```

The subscription API has no issues-only mode: `subscribed=true` is
**All Activity** (issues, pull requests, releases, discussions, and security
alerts). If the user wants issues only, tell them to use
**Watch → Custom → Issues** in the repository UI instead, and do not set the
subscription.

Verify with:

```bash
gh api "repos/<owner>/<repo>/subscription" --jq .subscribed
```

### Step 3: Set the description and homepage

Read the project metadata from `pyproject.toml` (`[project].description`),
`package.json` (`description`), `Cargo.toml`, or the first paragraph of
`README.md`. Propose a one-line description (maximum 350 characters) and an
optional homepage URL. Ask the user to confirm or edit both.

```bash
gh repo edit <owner>/<repo> \
  --description "<description>" \
  --homepage "<homepage>"
```

Omit `--homepage` when there is no URL.

### Step 4: Set topics

Propose 5-15 topics from the language, framework, integrations, and purpose.
Use lowercase hyphenated slugs. GitHub accepts up to 20 topics. Ask the user
to confirm the list before applying it.

Replace the whole list so the command is safe to run again:

```bash
gh api -X PUT "repos/<owner>/<repo>/topics" \
  -H "Accept: application/vnd.github+json" \
  --input - <<'JSON'
{"names": ["topic-one", "topic-two", "topic-three"]}
JSON
```

Verify with:

```bash
gh api "repos/<owner>/<repo>/topics" --jq .names
```

### Step 5: Sponsor button (public repositories only)

Ask only when the repository is public:

> Queres um botão de doação (GitHub Sponsors) neste repositório?

If the answer is no, do nothing. **Never** create an account-level `.github`
funding file: it would add the button to repositories that opted out.

If the answer is yes:

1. Determine the funding username. Default: the authenticated user
   (`gh api user --jq .login`). For an organization repository, ask.
2. Confirm the account has an active sponsors listing:
   ```bash
   gh api graphql -f query='query { user(login: "<funding-user>") { hasSponsorsListing } }'
   ```
   If `hasSponsorsListing` is false, explain that the button would not work
   and skip the donation step.
3. Create `.github/FUNDING.yml` from `assets/FUNDING.yml.tmpl`, replacing
   `{{username}}` with the funding username. Use the normal signed commit
   flow. Do not disable `commit.gpgsign`. Ask before committing and pushing.
4. Enable the repository feature:
   ```bash
   repo_id=$(gh api "repos/<owner>/<repo>" --jq .node_id)
   gh api graphql \
     -f query='mutation($id: ID!) { updateRepository(input: {repositoryId: $id, hasSponsorshipsEnabled: true}) { repository { hasSponsorshipsEnabled } } }' \
     -f id="$repo_id"
   ```
5. Verify the funding link and the button:
   ```bash
   gh api graphql -f query='query {
     repository(owner: "<owner>", name: "<repo>") {
       hasSponsorshipsEnabled
       fundingLinks { platform url }
     }
   }'
   curl -s "https://github.com/<owner>/<repo>" \
     | grep -o '"showSponsorButton":[a-z]*' | head -1
   ```

If the page still shows `false`, wait a few seconds and retry. A missing
button after a retry means the repository feature or the funding file was not
applied correctly.

### Step 6: Branch protection

Ask:

> Queres proteger a default branch?

If yes, also ask:

> Permitir que administradores façam bypass da proteção?
> Convenção atual: sim (`enforce_admins=false`).

Collect the required checks from `.github/workflows/*.yml`: use the job
`name` when present, otherwise the job id. Typical values are `lint` and
`test`. If there is no CI, use no required checks. Ask the user to confirm.

Apply the rule only after the workflows are on the default branch and the
repository has at least one commit:

```bash
gh api -X PUT "repos/<owner>/<repo>/branches/<branch>/protection" \
  -H "Accept: application/vnd.github+json" \
  --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "checks": [
      {"context": "lint", "app_id": 15368},
      {"context": "test", "app_id": 15368}
    ]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": null,
  "restrictions": null,
  "required_linear_history": false,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": false
}
JSON
```

- Set `enforce_admins` from the answer.
- Use `"required_status_checks": null` when there are no checks.
- Use `app_id: 15368` for checks reported by GitHub Actions. For a different
  CI provider, ask for its app id.

Require signed commits:

```bash
gh api -X POST "repos/<owner>/<repo>/branches/<branch>/protection/required_signatures"
```

Read the rule back and print: required checks, strict mode, signed commits,
force pushes, deletions, and admin bypass.

Private repositories on GitHub Free cannot use branch protection. Tell the
user instead of promising it.

### Step 7: Verify and report

Print a short table with:

- repository URL and visibility;
- description and topic count;
- notification subscription state;
- sponsor button state (public repositories);
- required checks and strict mode;
- signed commits, force pushes, deletions, and admin bypass.

## Guardrails

- Never add funding to a private repository.
- Never create an account-level default funding file.
- Never disable commit signing.
- Never publish packages, releases, or container images.
- Never change notification settings without asking.
- Ask before changing repository settings or pushing commits.
