---
name: gocommits
description: Summarize latest bug fix, performance, and security commits from Go projects, with what, how, and why
---

Read the commits published in the last 7 days on the default branch of

- github.com/IBM/sarama
- github.com/gin-gonic/gin
- github.com/go-sql-driver/mysql
- github.com/klauspost/compress
- github.com/minio/minio-go
- github.com/minio/minlz
- github.com/redis/go-redis
- github.com/uber-go/zap
- github.com/grpc/grpc-go
- github.com/protocolbuffers/protobuf-go
- github.com/go-gorm/gorm

Before fetching, run `gh auth status` to confirm authentication; unauthenticated `gh api` is limited to 60 requests per
hour. Process the repos one at a time — do not run requests in parallel. If authentication is missing or the rate limit
is hit, fall back to `git clone --depth 100 <repo>` and `git log --since=7.days` for each repo instead of `gh api`.

Otherwise, use `gh api repos/<owner>/<repo>/commits -f since=<ISO date for 7 days ago> --paginate` to list commits from
newest to oldest, stopping at the cached SHA for that repo. Then read the commit message and the diff or linked PR/issue
of promising ones.

Before reading anything, check `~/.cache/gocommits/seen.json` (create the directory and file with `{}` if missing). It
is a JSON object mapping canonical repo URL to the ISO date last checked and the SHA of the newest commit seen, e.g.
`"https://github.com/IBM/sarama": {"date": "2026-12-02", "sha": "<full SHA>"}`, with `sha` as `null` when no commit was
seen. Store only the URL, date, and SHA — never commit messages, diffs, or summaries. For a cached repo, skip commits up
to and including its SHA; do not re-fetch or re-read them. Treat trailing slashes, URL fragments, and tracking query
parameters as equivalent when canonicalizing repo URLs.

1. For each commit in the last 7 days that is newer than its repo's cached SHA, check if it fixes a bug, improves
   performance, or fixes a security issue. Judge by the commit message and linked PR/issue; read the diff when the
   message is vague. If it is, summarize in 1-2 sentences what changed and provide a link to the commit, explaining the
   root cause, how it was fixed, and why it matters so the reader can learn. If it is not relevant, skip it. Only report
   commits newer than the previously cached SHA. If no relevant commits are found across all projects, say "No relevant
   bug fix, performance, or security commits found.", stop summarizing, and continue to step 3.

2. Otherwise, finish with a section titled "New Go commits to learn from". Include only concrete, actionable ideas from
   these commits: a pattern to adopt, a pitfall to avoid, a debugging trick, or a habit to change. For each, give one
   line on why it matters plus the source link. If none apply, say so.

3. After summarizing, write back to `~/.cache/gocommits/seen.json`: add one entry per repo encountered in this run,
   using today's date. If new commits were seen, store the newest SHA (including commits that were not relevant); if the
   repo had no new commits, keep its existing SHA and only refresh the date. For a repo with no cache entry and no
   commits in the window, store `sha: null`. Preserve all existing entries for repos not checked.
