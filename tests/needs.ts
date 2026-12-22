import { test } from '@playwright/test';

// Some tests need a build that hugo server doesn't give them. Against a site without it they
// skip, and the report says what they need.

const found = new Map<string, Promise<boolean>>();

function exists(path: string) {
  const url = new URL(path, test.info().project.use.baseURL).href;
  if (!found.has(url)) found.set(url, fetch(url, { method: 'HEAD' }).then(r => r.ok, () => false));
  return found.get(url)!;
}

export async function skipUnlessFound(path: string, needs: string) {
  test.skip(!(await exists(path)), `needs ${needs}`);
}

// Search runs on Pagefind, and only a full build has its index
export const needsPagefind = () =>
  skipUnlessFound('/pagefind/pagefind.js', 'a full build with a Pagefind index: see the top of tests/search.spec.ts');
