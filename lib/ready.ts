import { loadSettings } from "./settings";
import { loadTokens } from "./tokens";

/**
 * Load the cached token list and admin settings. Await this at the top of every page, API route
 * and worker tick that uses rules(), publicRules() or the token lookups.
 */
export async function ready() {
  await Promise.all([loadTokens(), loadSettings()]);
}
