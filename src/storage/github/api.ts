// The parts of GitHub's REST API the app uses. api.github.com accepts requests from browsers.

export type GitHubUser = { login: string; id: number; name?: string };
export type GitHubRepository = { fullName: string; private: boolean; defaultBranch: string };

async function get<T>(token: string, path: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${path}`);
  return (await response.json()) as T;
}

export async function currentUser(token: string): Promise<GitHubUser> {
  const user = await get<{ login: string; id: number; name?: string | null }>(token, "/user");
  return { login: user.login, id: user.id, name: user.name ?? undefined };
}

/** The name and private email address GitHub gives a user for commits. */
export const commitAuthor = (user: GitHubUser) => ({
  name: user.name || user.login,
  email: `${user.id}+${user.login}@users.noreply.github.com`,
});

type RawRepository = { full_name: string; private: boolean; default_branch: string };

const fromRaw = (repository: RawRepository): GitHubRepository => ({
  fullName: repository.full_name,
  private: repository.private,
  defaultBranch: repository.default_branch,
});

/** A repository named as owner/name. */
export async function repositoryNamed(token: string, fullName: string): Promise<GitHubRepository> {
  const [owner, name] = fullName.split("/");
  return fromRaw(
    await get<RawRepository>(token, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name ?? "")}`),
  );
}

/** The repositories the user has given the GitHub App, across all its installations. */
export async function accessibleRepositories(token: string): Promise<GitHubRepository[]> {
  const { installations } = await get<{ installations: { id: number }[] }>(token, "/user/installations?per_page=100");
  const lists = await Promise.all(
    installations.map((installation) =>
      get<{ repositories: RawRepository[] }>(token, `/user/installations/${installation.id}/repositories?per_page=100`),
    ),
  );
  return lists
    .flatMap((list) => list.repositories)
    .map(fromRaw)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}

/**
 * A file's text on a branch, or undefined if there is no such file. Read without git, for a tab that shows a
 * plan another tab is syncing.
 */
export async function fileText(token: string, fullName: string, path: string, branch: string) {
  const response = await fetch(
    `https://api.github.com/repos/${fullName}/contents/${path}?ref=${encodeURIComponent(branch)}`,
    { headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github.raw+json" }, cache: "no-store" },
  );
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${path} in ${fullName}`);
  return response.text();
}
