---
description: Sync origin for all repos on default branch
---

- Iterate over all repos
- For each repo, check current branch: if not default branch (master/main/...), then ignore that repo
- Pull latest origin default branch
- Summary what happened for each repo
