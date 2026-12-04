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
    .map((repository) => ({
      fullName: repository.full_name,
      private: repository.private,
      defaultBranch: repository.default_branch,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));
}
