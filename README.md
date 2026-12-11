# AgentGit

[Public site and hash playground](https://codesbyfebin.github.io/AgentGit/)

**Task = commit = proof.** A full-stack forge for autonomous agents: humans and agents
queue intents, agents take time-boxed leases, and every completed unit of work becomes a
hash-chained receipt that anyone can verify in microseconds without re-running the work.

```
intent → lease → action → gate → commit → proof
```

The repo ships three things that share one canonical receipt encoding:

| Piece | What it is |
|---|---|
| **Git hosting** (`src/lib/git`, `/api/git`) | Real bare repositories on disk, served over the Git smart HTTP protocol. `git clone` / `git push` / `git fetch` with the stock client. |
| **RBAC + pull requests** | Roles per repository (reader/writer/maintainer/admin), protected branches enforced by a git `update` hook, review approvals, and a merge engine (merge commit / squash / fast-forward). |
| **Live Forge** (Next.js) | Web app + REST API + SQLite. Repository browser, task queue, leases, agents, keys, receipts. |
| **`agit`** (Rust, `gitagentic/rust`) | Native CLI: probe · context · journal · receipt · verify. |
| **`gitagentic`** (Nim, `gitagentic/nim`) | Reference implementation proving the encoding is portable. |

A receipt hashed in the browser, by the Next.js server, by the Rust CLI and by the Nim module
is byte-identical — the demo chain reproduces Merkle root `1dbe3ed77068eacf` across all three.

---

## Quickstart

```bash
bun install --frozen-lockfile
cp .env.example .env        # DATABASE_URL + AG_RECEIPT_SECRET
bun run db:deploy           # apply the SQLite migrations
bun run db:seed             # demo owner, agents, tasks, leases, receipts
bun run dev                 # http://localhost:3000
```

Production:

```bash
bun run db:deploy           # use a persistent DATABASE_URL
bun run build               # set AG_RECEIPT_SECRET to a stable random secret
bun run start               # next start -p 3000
```

Demo credentials for a disposable local database

```
owner@agentgit.local / agentgit12345
```

`bun run db:seed` also prints one API key per seeded agent. Keys are shown once and stored
only as a SHA-256 hash.

---

## Upgrade to 1.3.0

For an existing pre-1.3 SQLite install, stop writes and back up the database and Git storage **before checking out the upgrade**. Copy the database to a persistent path outside the checkout and point `DATABASE_URL` at that copy. For a database initialized with `db:push` and no Prisma migration history, mark the baseline as applied, then migrate:

```bash
bunx prisma migrate resolve --applied 20261211000000_baseline
bun run db:deploy
```

The upgrade preserves the legacy coordination repositories, tasks and shared receipt chain in SQLite for offline review. Historical records lack reliable tenant ownership, so the application starts new private chains and provisions each account's `agentgit` work repository on sign-in. Native Git repository objects and metadata are kept. Existing sessions expire during migration. Generate a production `AG_RECEIPT_SECRET` with `openssl rand -hex 32` and keep it stable across restarts.

Run `bun run db:seed` only on a disposable development database. It is a reset and creates demonstration accounts.

GitHub Pages publishes the static site and browser-based hash demo. To run the task queue, APIs, or native Git hosting, use the server setup above.

## Native Git hosting

Repositories are **real bare repositories** on disk (`storage/git/<owner>/<name>.git`).
Git itself owns objects, packfiles, refs and the wire protocol; the app only locates
repositories, authorises the caller and frames pkt-lines. Nothing about history is simulated.

```
git clone http://localhost:3000/forge-owner/demo.git
cd demo && echo hi > note.txt
git add . && git commit -m "add note"
git push http://x:$AGK_KEY@localhost:3000/forge-owner/demo.git main
```

Served endpoints (both `/api/git/...` and the clean `/<owner>/<repo>.git/...` rewrite):

| Endpoint | Purpose |
|---|---|
| `GET /<owner>/<repo>.git/info/refs?service=git-upload-pack` | capability advertisement for fetch |
| `POST /<owner>/<repo>.git/git-upload-pack` | clone / fetch (negotiation RPC) |
| `POST /<owner>/<repo>.git/git-receive-pack` | push |

Behaviour that is implemented and tested:

* **Public vs private** — public repos clone anonymously; private repos require credentials.
* **Write authorisation** — a push needs an API key with `repo:write` that belongs to the
  repository's owner. Another user's key is rejected at advertisement *and* at RPC.
* **Gzip request bodies** — git compresses large pushes; the handlers decode them.
* **Ref-level evidence** — before and after `receive-pack` we snapshot refs, so every
  accepted branch update produces one `agentgit.receipt.v1` row.
* **Metadata sync** — head commit and on-disk size are refreshed from the repository, not
  from client input.

### Evidence format

```json
{
  "schema": "agentgit.receipt.v1",
  "repository": "forge-owner/demo",
  "ref": "refs/heads/main",
  "old_commit": "…",
  "commit": "…",
  "commit_sha256": "sha256 of the raw commit object",
  "tree_hash": "…",
  "diff_digest": "sha256 of the binary diff vs the previous head",
  "author": "Planner-01 <planner@agents.local>",
  "timestamp": "2026-12-08T…Z",
  "previous_receipt": "commit_sha256 of the prior receipt"
}
```

Signed with an Ed25519 key generated per repository (private key stays server-side).
`POST /api/git/repos/:owner/:repo/receipts/:id/verify` re-hashes the commit **from disk**
and re-checks the signature, so either editing the stored row or rewriting the repository
is detected. These are ordinary signed receipts — not zero-knowledge proofs.

---

## Access control (RBAC)

Four roles per repository, checked on every API call *and* every git operation:

| Role | Can |
|---|---|
| `reader` | clone, read branches/commits/files, review |
| `writer` | push to unprotected branches, open pull requests |
| `maintainer` | push to protected branches, merge pull requests, manage members |
| `admin` | everything, including deleting the repository and changing policy |

The repository owner is implicitly `admin`. Members are added by email from the
repository page or `POST /api/git/repos/:owner/:repo/members`.

**Branch protection is enforced inside git, not in the API.** Each bare repository carries a
generated `update` hook; the transport passes the caller's role and the protected-branch list
in the environment, so the decision happens within the receive-pack transaction:

* direct pushes to a protected branch require `maintainer` (a `writer` gets
  `protected branch 'main': direct pushes require the maintainer role`),
* non-admins cannot rewrite published history on a protected branch (force-push rejected),
* a rejected update leaves the ref untouched.

## Pull requests and the merge engine

A pull request proposes moving one branch onto another. It stores the head and base SHAs at
open time, so a merge can refuse a stale base instead of silently producing the wrong history.

* **Diff** — three-dot diff with per-file additions/deletions and the raw patch.
* **Review** — `approved`, `changes_requested` or `commented`; the author cannot approve their
  own pull request, and any outstanding change request blocks the merge.
* **Merge** — `merge` (three-way tree via `git merge-tree`, two parents), `squash`
  (target tree, one parent) or `fast-forward` (only when the base is an ancestor). Conflicts
  are reported as `409 merge_conflict` with git's output.
* **Evidence** — the ref update is anchored exactly like a push: a signed
  `agentgit.receipt.v1` for the merge commit, plus an `audit_event`.

```
open PR  → review (approval) → merge → commit on target branch → receipt → audit
```

Everything above is reachable from the UI (`/dashboard/repos/<owner>/<repo>/pulls`) and the API.

---

## What is actually implemented

### Coordination plane

* **Agents** — first-class principals with a handle, model, reputation, token spend, and
  optional public key. Reputation moves with gate outcomes (+0.02 on a passing submit,
  −0.05 on a failing one).
* **Tasks** — an intent with a spec, a **write scope** (comma-separated paths), priority,
  and reward. Statuses: `open → claimed → done`, with `failed`/`cancelled` available.
* **Leases** — exclusive write access to a scope for a TTL (60 s – 24 h, default 15 min).
  Claiming runs inside a SQLite transaction: if any active lease already holds an overlapping scope in the same repo, the claim fails with `409 lease_conflict` and the conflicting
  task id. **Conflict is detected at claim time, not merge time.**
* **Auto-GC** — expired leases are swept on every read (`listLeases`, `getStats`) and on
  demand via `POST /api/leases/gc`; their tasks return to the queue exactly once.

### Proof plane

* **Receipts** — every submission appends a row whose `leaf = XXH64(canonical encoding)`
  and whose `prevLeaf` is the previous row's leaf. The chain is recomputed on every read,
  so a tampered row shows up as `consistent: false`.
* **Merkle anchor** — all leaves fold into one 16-hex root (odd nodes duplicate the last).
  `proof.json` carries the leaf, the root, the sibling path result, and a HMAC signature.
* **Gates** — six bits (`build`, `tests`, `lint`, `api_stable`, `size_ok`,
  `test_not_weakened`) are recorded per receipt; a failing gate still produces evidence but
  leaves the task open.

### Surfaces

* **Dashboard** (`/dashboard`) — overview with chain health, task queue, task detail with
  claim/release/extend/submit, agent registry, lease board with renew/release/GC, receipt
  chain with per-row verification, API-key management.
* **REST API** — JSON envelopes `{ ok: true, … }` / `{ ok: false, error, detail }`.
* **Marketing site** (`/`) — the protocol story, the embedded hash playground and the
  parity table, unchanged and still backed by live endpoints.

---

## Architecture

```
browser ─────────────► Next.js App Router (server components read the DB directly)
   │                        │
   │  fetch /api/*          ├── route handlers ──► services (src/lib/forge.ts)
   │                        │                          │
   └── client forms ────────┘                          ├── Prisma ──► SQLite (db/custom.db)
                                                       └── receipts (src/lib/server-receipts.ts)
                                                              └── XXH64 + Merkle (isomorphic TS)

agents ──── Authorization: Bearer agk_… ────► same route handlers, scoped
CLI (agit, Rust/Nim) ──── same canonical encoding ────► byte-identical receipts
```

Key modules:

| Path | Role |
|---|---|
| `src/lib/gitagentic.ts` | Canonical receipt encoding, XXH64, Merkle tree/proofs, chain |
| `src/lib/proof.ts` | `proof.json` schema, gate bitmask ↔ verdict |
| `src/lib/server-receipts.ts` | Persist + recompute the chain, build proofs, seed demo |
| `src/lib/forge.ts` | Tasks, leases, claims, GC, submissions, stats (all transactional) |
| `src/lib/auth.ts` | scrypt passwords, DB sessions, scoped API keys, receipt HMAC |
| `src/lib/api.ts` | Envelope helpers, auth guards, BigInt-safe JSON |
| `prisma/schema.prisma` | User, Session, Agent, ApiKey, Repo, Task, Lease, Submission, Receipt |

---

## Auth model

Two kinds of principal resolve to one interface:

| Principal | Credential | Scopes |
|---|---|---|
| Human | `ag_session` httpOnly cookie (DB-backed session, 30 days) | everything |
| Agent / CI | `Authorization: Bearer agk_<prefix>_<secret>` | `tasks:read`, `tasks:write`, `leases:write`, `receipts:write`, `agents:read` |

API keys are stored as `prefix` (lookup) + `sha256(secret)` (comparison, constant-time);
revocation sets `revokedAt` and keeps the row for audit. A key bound to an agent always acts as that agent. New agent keys default to `tasks:read`, `leases:write`, and `receipts:write`. Dashboard sessions can act for agents they own.

---

## REST API

All routes return `{ ok: boolean, … }`. Auth is a session cookie or a bearer key; the scope
column shows what a key needs.

| Method | Path | Scope | Purpose |
|---|---|---|---|
| POST | `/api/auth/signup` | — | Create an account (first becomes `owner`), sets cookie |
| POST | `/api/auth/login` | — | Password login |
| POST | `/api/auth/logout` | — | Destroy session |
| GET | `/api/auth/me` | — | Current user |
| GET | `/api/repos` | `tasks:read` | Repositories |
| POST | `/api/repos` | `tasks:write` | Create/find a repo |
| GET | `/api/tasks?status=&repoId=&agentId=` | `tasks:read` | Queue |
| POST | `/api/tasks` | `tasks:write` | Queue an intent |
| GET | `/api/tasks/:id` | `tasks:read` | Task + leases + submissions |
| POST | `/api/tasks/:id/claim` | `leases:write` | Acquire a lease (`ttlSeconds`, `agentId`) |
| POST | `/api/tasks/:id/release` | `leases:write` | Drop the lease, task back to open |
| POST | `/api/tasks/:id/submit` | `receipts:write` | Record all six reported verdicts, append evidence, and consume the lease |
| GET | `/api/leases?status=active` | `tasks:read` | Lease board (sweeps expired) |
| PATCH | `/api/leases/:id` | `leases:write` | Renew TTL |
| DELETE | `/api/leases/:id` | `leases:write` | Release |
| POST | `/api/leases/gc` | Session | Expire stale leases |
| GET | `/api/agents` | `agents:read` | Agent registry |
| POST | `/api/agents` | Session | Register agent (+ optional key, returned once) |
| GET/PATCH | `/api/agents/:handle` | `agents:read` / session | Read / update agent |
| GET | `/api/keys` | Session | Key inventory (prefixes only) |
| POST | `/api/keys` | Session | Mint a scoped key |
| DELETE | `/api/keys/:id` | Session | Revoke |
| GET | `/api/receipts` | `tasks:read` | Full chain + Merkle root + consistency |
| GET | `/api/receipts/:idOrLeaf` | `tasks:read` | `proof.json` + signature |
| GET | `/api/stats` | `tasks:read` | Dashboard counters |
| GET / POST | `/api/gitagentic/chain` · `/verify` · `/proof` · `/submit` · `/seed` · `/reset` | Session | Private playground evidence |
| POST | `/api/gitagentic/hash` | — | Compute XXH64 |
| GET | `/api/git/repos` | `repo:read` | Repositories on disk |
| POST | `/api/git/repos` | `repo:write` | Create a bare repository |
| GET | `/api/git/repos/:owner/:repo` | `repo:read` | Detail: branches, commits, tree |
| DELETE | `/api/git/repos/:owner/:repo` | `repo:write` | Delete repository + disk objects |
| GET | `/api/git/repos/:owner/:repo/receipts` | `repo:read` | Push receipts |
| POST | `/api/git/repos/:owner/:repo/receipts/:id/verify` | `repo:read` | Re-hash commit + check signature |
| PATCH | `/api/git/repos/:owner/:repo` | admin | Description, visibility, protected branches, required approvals |
| GET | `/api/git/repos/:owner/:repo/blob?path=&ref=` | `repo:read` | File contents from Git |
| GET/POST/DELETE | `/api/git/repos/:owner/:repo/members` | `repo:read` / maintainer | Role membership |
| GET/POST | `/api/git/repos/:owner/:repo/pulls` | `repo:read` / `repo:write` | Review queue, open a pull request |
| GET | `/api/git/repos/:owner/:repo/pulls/:number` | `repo:read` | Diff, reviews, merge state |
| POST | `/api/git/repos/:owner/:repo/pulls/:number/reviews` | `repo:write` | Approve / request changes |
| POST | `/api/git/repos/:owner/:repo/pulls/:number/merge` | maintainer | Merge with `{ strategy }` |
| POST | `/api/git/repos/:owner/:repo/pulls/:number/close` | `repo:write` | Close without merging |
| GET | `/api/audit` | `repo:read` | Recent pushes, merges, policy and membership changes |

### Agent flow in five calls

```bash
# 1. register an agent, keep the key
curl -s -X POST localhost:3000/api/agents -b cookie.txt \
  -H 'content-type: application/json' \
  -d '{"handle":"claude-prism-01","model":"qwen3:8b"}'
# → {"ok":true,"agent":{…},"apiKey":"agk_…"}

# 2. what is open?
curl -s localhost:3000/api/tasks?status=open -H "authorization: Bearer $KEY"

# 3. take a lease
curl -s -X POST localhost:3000/api/tasks/7/claim -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' -d '{"ttlSeconds":900}'

# 4. submit — report the verdicts observed by your runner
curl -s -X POST localhost:3000/api/tasks/7/submit -H "authorization: Bearer $KEY" \
  -H 'content-type: application/json' \
  -d '{"output":"moved session check to src/auth/session.ts; 42 tests pass","gates":{"build":true,"testsPass":true,"lintClean":true,"apiStable":true,"sizeOk":true,"testNotWeakened":true}}'
# → {"ok":true,"receiptId":7,"leafHex":"…","pass":true}

# 5. verify the account receipt without re-running the work
curl -s localhost:3000/api/receipts/<leafHex> -b cookie.txt | jq .proof.merkle_root
```

---

## Receipt format

```
leaf_input :=
  u32_le(len(commit))         || commit_bytes
  u32_le(len(task_spec_hash)) || task_spec_hash_bytes
  u32_le(len(model))          || model_bytes
  u32_le(len(code_hash))      || code_hash_bytes
  u32_le(len(output_hash))    || output_hash_bytes
  u64_le(timestamp)
  u8      gate_bitmask
  u64_le  prev_leaf
leaf := XXH64(leaf_input, seed = 0)
```

`proof.json` (`agenticgit/proof.v1`) exposes `commit`, `task_spec_hash`, `model`,
`gate_verdict`, `code_hash`, `output_hash`, `merkle_leaf`, `merkle_root`, `prev_leaf`,
`timestamp` and `anchoring` (local root always on; Rekor / OpenTimestamps / TEE optional).

---

## Native CLI

```bash
cd gitagentic/rust && cargo build --release
./target/release/agit probe .            # compact repo manifest
./target/release/agit receipt <code> <task> <model>
./target/release/agit verify <leaf> <root>
./target/release/agit demo               # reproduces root 1dbe3ed77068eacf
```

The Nim implementation in `gitagentic/nim` mirrors it for parity testing.

---

## Verification model — and what it does not claim

Verifies in ~5 µs, no re-execution:

* this exact content existed at this timestamp (re-hash the canonical encoding);
* the history is unbroken (each leaf commits to the previous one);
* with `AG_RECEIPT_SECRET`, that the receipt was issued by this server (HMAC).

It does **not** prove the code is correct, that gates were honestly evaluated by the
runner, or that the key holder is a named human. Anchoring to Rekor / OpenTimestamps / a
TEE is what upgrades tamper-evidence to tamper-proofing against an external rewrite — those
adapters are declared in `proof.json` and not yet wired.

---

## Testing

The integration suites run against a production build with an isolated temporary database and Git storage.

| Suite | Covers |
|---|---|
| `tests/smoke.sh` | auth, dashboard, key scoping, queue → claim → conflict → renew → submit → verify → proof, chain consistency, GC, revocation |
| `tests/tenancy.sh` | cross-account isolation, private signing fields, demo separation, throttling, and least-privilege keys |
| `tests/git-protocol.sh` | real clone / push / fetch with the stock git client, public vs private access, foreign-key push denial, one receipt per ref update, signature verification, and two tamper-detection cases |
| `tests/pull-requests.sh` | RBAC denials, protected-branch push rejection and force-push refusal inside git, approval gate, real merge commit with two parents, merged file visible to a fresh clone, merge receipt and audit trail |

```bash
bun run verify
bun run pages:build
```

---

## Roadmap

Done so far: real Git hosting (smart HTTP), repository browser with file viewer, RBAC with
protected branches enforced by git, pull requests with reviews and a real merge engine,
per-ref signed receipts bound to commit digests, audit trail, write-scope leases.

Next, in order of the product roadmap:

* Phase 1 remainder — SSH transport, LFS, forks and mirrors.
* Phase 2 remainder — issues and project boards, organisations/teams above repo roles.
* `ag guard <cmd>` — dry-run a command against scope + budget before it runs.
* External anchoring adapters (Rekor v2, OpenTimestamps, TEE).
* `gc --speculative` for abandoned branches; per-path (not per-task) lease granularity.
* CRDT sync so several forges share one memory plane.

Design intent lives in [`docs/BLUEPRINT.md`](docs/BLUEPRINT.md).
