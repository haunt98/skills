---
description: Summarize last week's AI articles and summarize AI/agent takeaways
---

Read the articles published in the last 7 days on

- https://blog.exe.dev/ (RSS feed https://blog.exe.dev/rss.xml)
- https://ampcode.com/chronicle (RSS feed https://ampcode.com/news.rss)
- https://earendil.com/posts/

Before reading anything, check `~/.cache/haunt98-aiblogs/seen.json` (create the directory and file with `{}` if
missing). It is a JSON object mapping canonical article URL to the ISO date it was first seen. Store only the URL and
date — never the full article text or summaries in the cache. Skip any article whose canonical URL is already a key in
that file, and do not re-fetch or re-read its content. Treat URL fragments, tracking query parameters, and trailing
slashes as equivalent when canonicalizing URLs.

1. For each remaining article, check if it is relevant to AI or agents. If it is, summarize the article in 1-2 sentences
   and provide a link to the article. If it is not relevant, skip it. If no relevant articles are found across all
   sources, say "No relevant AI/agent articles this week." and stop.

2. Otherwise, finish with a section titled "New AI / Agent things to read, learn, or apply". Include only concrete,
   actionable ideas from these articles: a tool to try, a pattern to adopt, or a habit to change. For each, give one
   line on why it matters plus the source link. If none apply, say so.

3. After summarizing, write back to `~/.cache/haunt98-aiblogs/seen.json`: add every article encountered in this run
   (relevant or not) with today's date only, preserving all existing entries. Only report articles that were not already
   cached.
