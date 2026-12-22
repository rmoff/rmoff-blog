#!/usr/bin/env python3
"""Create PostHog annotations for published blog posts that don't have one yet.

Reads the CSV printed by `hugo list published`, takes the posts dated on or
after TRACKING_START, and creates a project annotation for each one that has
none. Re-running is safe: a post whose URL path already appears in an
annotation is skipped.

Usage:
    docker run --rm -v "$PWD":/src rmoff-blog:local list published \\
      | python3 scripts/posthog_annotations.py [--dry-run]

Requires POSTHOG_API_KEY: a PostHog personal API key with the
annotation:read and annotation:write scopes. Standard library only.
"""

import argparse
import csv
import json
import os
import sys
import urllib.error
import urllib.request
from urllib.parse import urlparse, urlunparse

POSTHOG_HOST = "https://eu.posthog.com"
PROJECT_ID = 39273
ANNOTATIONS_URL = f"{POSTHOG_HOST}/api/projects/{PROJECT_ID}/annotations/"

# Date of the first $pageview in the project.
TRACKING_START = "2024-11-13"


class NoRedirects(urllib.request.HTTPRedirectHandler):
    """Refuse every redirect, so the key is only ever sent to POSTHOG_HOST."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, f"refused redirect to {newurl}", headers, fp)


OPENER = urllib.request.build_opener(NoRedirects)


def api(method, url, key, body=None):
    if not url.startswith(ANNOTATIONS_URL):
        raise ValueError(f"refusing to send the key to {url}")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {key}")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with OPENER.open(req, timeout=30) as resp:
        return json.load(resp)


def next_page_url(next_url):
    """Keep only the query of PostHog's `next` link, on our own HTTPS origin and path.

    A proxy can rewrite `next` to http:// or another host; the key must never follow it there.
    """
    if not next_url:
        return None
    parsed = urlparse(next_url)
    if parsed.path != urlparse(ANNOTATIONS_URL).path:
        raise ValueError(f"unexpected pagination link path: {parsed.path}")
    return urlunparse(urlparse(ANNOTATIONS_URL)._replace(query=parsed.query))


def existing_annotations(key):
    contents = []
    url = f"{ANNOTATIONS_URL}?limit=200"
    while url:
        page = api("GET", url, key)
        contents.extend(a.get("content") or "" for a in page["results"])
        url = next_page_url(page.get("next"))
    return contents


def published_posts(csv_file):
    posts = []
    for row in csv.DictReader(csv_file):
        if row["kind"] != "page" or row["section"] != "post":
            continue
        if row["date"] < TRACKING_START:
            continue
        posts.append(
            {
                "date": row["date"],
                "title": row["title"],
                "path": urlparse(row["permalink"]).path,
            }
        )
    return sorted(posts, key=lambda p: p["date"])


def annotation_content(post):
    return f"Post: {post['title']} ({post['path']})"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "csv",
        nargs="?",
        type=argparse.FileType("r"),
        default=sys.stdin,
        help="Output of `hugo list published` (default: stdin)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="List the annotations that would be created; create nothing",
    )
    args = parser.parse_args()

    key = os.environ.get("POSTHOG_API_KEY", "").strip()
    if not key:
        sys.exit("POSTHOG_API_KEY is not set")
    if not key.isprintable() or " " in key:
        sys.exit("POSTHOG_API_KEY contains spaces or control characters; check how it was pasted")

    posts = published_posts(args.csv)
    if not posts:
        sys.exit("No posts in the input. Did `hugo list published` fail?")

    try:
        existing = existing_annotations(key)
        # Match "(<path>)" exactly as annotation_content writes it, so /foo/ doesn't match /foo/bar/.
        missing = [p for p in posts if not any(f"({p['path']})" in c for c in existing)]
        print(
            f"{len(posts)} posts since {TRACKING_START}, "
            f"{len(posts) - len(missing)} already annotated, {len(missing)} to create."
        )
        for post in missing:
            content = annotation_content(post)
            if args.dry_run:
                print(f"  would create  {post['date']}  {content}")
                continue
            api(
                "POST",
                ANNOTATIONS_URL,
                key,
                {"content": content, "date_marker": post["date"], "scope": "project"},
            )
            print(f"  created  {post['date']}  {content}")
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:500].replace(key, "[key]")
        sys.exit(f"PostHog API error {e.code} on {e.url}: {detail}")
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        sys.exit(f"PostHog request failed: {str(e).replace(key, '[key]')}")


if __name__ == "__main__":
    main()
