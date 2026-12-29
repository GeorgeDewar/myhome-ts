# Plan storage, history and sync

How plans are stored, versioned and shared between devices, and the decisions behind it. The history on the device, the plan file and GitHub are built; as-built.md describes them. Decided with the user on 2026-12-04, except where an item says "proposed". Planned work is summarised in todo.md.

## Goals

- Edit the same plan on any device, through a hosted copy of the app, and locally through a desktop app (Tauri).
- When others use the app, let them choose where their plans are kept: on their own device, in their own GitHub account, or perhaps in their own Google Drive or OneDrive.
- Keep a git history of every plan, mostly invisible to the user, while the JSON stays easy to get at for anyone who wants to inspect or edit it.

## Decisions

- **One file per plan.** It is a zip file with its own extension, holding the plan JSON, all supporting files (such as textures) and the history. A single file is easy to download, email, open in the desktop app and store in any cloud service.
- **The history is git.** Anyone can inspect git with common tools: the command line, VS Code, GitHub Desktop. Alternatives considered are listed at the end.
- **Everything runs in the client, using isomorphic-git.** There is no server of ours holding plans or users' sign-in tokens. The hosted app is static files. Cloud storage can only replace whole files, so a server would not avoid re-uploading the file. It would only move the upload, at the cost of running a service and holding other people's tokens.
- **Every change is a commit.** Each finished action (a drag, an Apply in a dialog, a property change) commits, with a message describing it. This gives undo and redo, and a complete record.
- **Offline editing of a plan kept in cloud storage is not supported.** So history may be rewritten. Devices sync often, so long-diverged copies do not arise, and old history can be thinned to keep the file small.

## The file

Contents of a `.myhome` file (built, except named versions):

    mimetype                 the file's media type, first and uncompressed
    README.txt               what this file is and how to look inside it
    plan.json                the current plan
    textures/carpet-3f9a1c2b.jpg   supporting files, named by type and content hash
    .git/HEAD
    .git/packed-refs         main and the tags of named versions
    .git/refs/               empty, but git needs it
    .git/objects/pack/….pack the history, in one or a few packs
    .git/objects/pack/….idx  an index for each pack

- **`mimetype`, as in EPUB and OpenDocument:** lets tools recognise the file without relying on its extension.
- **`README.txt`:**
  - says the file is a zip;
  - says `plan.json` is the current plan;
  - explains how to see the history: rename the file to `.zip`, unzip it, then run `git log`;
  - points to the format's documentation.
- **A cut-down `.git`:** only what git needs to read the history. Unzipping the file gives a working repository.
  - Never written: `config`, hooks, the working-tree index, reflogs, loose objects, `ORIG_HEAD`, `FETCH_HEAD`. Git 2.43 reads a repository with no `config` (see Findings).
  - Pack indexes are stored (proposed). They cost about 1.3 MB for 15,000 commits, as they're mostly hashes and don't compress. Leaving them out would save that, but isomorphic-git takes about 6 s to rebuild them, and anyone inspecting the file with git would have to run `git index-pack` first.
  - Leaving out hooks and config also matters for security. Someone who unzips a shared plan and runs git in it can't be made to run commands, at least not by a file the app wrote.
- **Supporting files are ordinary git files** (built 2026-12-29; replaces small pointer files in git, as Git LFS uses):
  - GitHub shows them normally, and the history is complete without special handling;
  - each is named by its type and a hash of its contents, such as `carpet-3f9a1c2b.jpg`. So a file never changes, two devices can't clash, and undo only restores the old name. The prefix is the type, not a material's or room's name, so that the name doesn't depend on how the file is used;
  - a file is committed together with the plan change that uses it;
  - in the zip, each is held twice, in the history and in the visible folder, which is accepted for its simplicity;
  - a texture that is no longer used stays in the folder as well as the history, as an undo may bring it back, so the plan doesn't shrink;
  - when opening a plan file, textures are read from its history, not the visible folder, so replacing one there by hand has no effect.
- **A photo a texture is made from isn't kept** (decided 2026-12-29), only the finished texture. Photos are large, may show the inside of a home and can carry its location, and couldn't be removed from the history later. Changing the crop means choosing the photo again.
- **The zip:**
  - Packs are stored uncompressed, since they're compressed already.
  - Unchanged entries are copied without recompressing them.
- **Reading a file:**
  - Read packs and loose objects, and any number of packs, so a file someone has committed to with ordinary git still opens. The next save tidies it up.
  - Ignore everything else under `.git`.
  - Reject paths that escape the zip, and entries whose uncompressed size is unreasonable.
- **Edits made outside the app:** if `plan.json` differs from the latest commit when the file is opened, the app commits it as "Edited outside MyHome", after checking it as when loading.
- **SHA-1 hashes,** as SHA-256 repositories aren't supported by most tools.

## History

- **Every change commits, off the main thread (proposed: a Web Worker).** Formatting this 44 KB plan took about 14 ms, and committing about 5 ms, in Node on a desktop (45 ms was measured for formatting earlier, in the app). Phones will be several times slower. Commits are queued so that edits never wait.
- **Commit messages** come from `PlanEditor`'s operations, summarised as an undo menu would show them, such as "Move wall12" or "Edit frontDoor", with the details listed after (built for GitHub).
- **Trailers in each commit message** record the app version and the format version.
- **Named versions are tags.**
- **Undo and redo are new commits** restoring an earlier version, so history is never rewritten (built; see open question 3).
- **We write packs ourselves, with deltas (built 2026-12-20).** isomorphic-git reads packs with deltas but writes every object whole, which would make 15,000 commits about 85 MB. Our writer stays narrow to avoid git's general (and hard) problem of choosing bases:
  - Only `plan.json` is stored as deltas, each against the next newer version, matched line by line. Everything else is stored whole.
  - Chains are capped at 250 deltas, then a full copy. If a delta isn't smaller than the full text, the full text is stored.
  - We also write each pack's index.
  - Each save writes one pack, copying the earlier entries without decompressing them. Thinning is to rewrite the pack from scratch.
  - Tests check every pack written with real git (`git index-pack`, `git fsck --full --strict`, `git log -p`), and decode deltas against the originals, including after randomised edits.
- **One pack rather than several:** adding a small pack for each sync was proposed. But each would need a whole copy of the plan, as git's deltas can't reach outside their pack, and copying the earlier entries takes little time (0.13 s for 5,000 changes).
- **The history screen must load commits as it scrolls:** listing 50 commits took 14 ms, listing all 15,000 about 3 s.
- **Thinning (proposed policy, numbers to be tuned):**
  - Keep every commit from the last 7 days.
  - For older history, combine runs of commits into one per editing session, where a gap of 30 minutes or more separates sessions.
  - Beyond 90 days, keep one commit per day.
  - Never remove tagged commits.
  - A combined commit's message lists those it replaces.
  - Thinning rewrites history, which is acceptable as above. A device whose base commit has gone reloads, replaying any unsynced changes by object.

## Storage and sync

The app always works on a git repository on the device, and treats the chosen storage as where it syncs to:

| Storage                  | Repository on the device               | Syncs to                                                                |
| ------------------------ | -------------------------------------- | ----------------------------------------------------------------------- |
| Local, desktop app       | The plan file, unpacked in app storage | The plan file, written in full and atomically                           |
| Local, browser           | Browser storage (IndexedDB)            | Download and open; on Chromium, a real file through the File System API |
| Google Drive or OneDrive | Browser storage                        | The plan file                                                           |
| GitHub                   | Browser storage                        | A real repository, by push and fetch through our Cloudflare Worker      |

- **Saving and uploading are separate.** Each action is saved and committed on the device as soon as its changes pause (half a second) or another action starts, so one action, even a held arrow key, is one commit. The file is uploaded in the background, a few seconds after the last change and when the app closes (GitHub pushes 2 seconds after the last commit). Phones on metered connections could sync less often.
- **Concurrent saves:**
  - Before uploading, the app checks that the stored file hasn't changed since it was read. OneDrive can refuse an upload on that basis; whether Google Drive's current API can needs checking.
  - If the file has changed, the app downloads it and merges by object, as below, then uploads.
- **Merging by object:**
  - Walls, openings and so on are matched by ID, in TypeScript, not line by line.
  - If both devices changed the same property, the user chooses.
  - Lists without IDs, such as a roof's edges, count as one property. An opening's items have had IDs since format 6.
  - The result must pass validation.
  - Both sides stay in the history.
- **Sign-in:** Google Drive and OneDrive allow sign-in and file access from the browser alone, but Google then needs a click to renew access, so its sign-in is to go through our Worker too (decided 2026-12-20, storage-choices.md). The narrow permissions, `drive.file` and OneDrive's app folder, let the app see only its own files, and keep Google's review lighter. GitHub's sign-in needs a client secret, and its token endpoint doesn't accept browser requests, even with PKCE (added in July 2025), so it goes through our Worker (below).
- **The providers' own version history:** Drive and OneDrive keep earlier copies on each upload, which may count against the user's storage quota. Uploading in the background rather than on every save limits this.

### GitHub

Decided on 2026-12-04:

- **A plan is a real repository** on GitHub, not a copy of the plan file, so that its history and diffs can be browsed on github.com. It holds what the plan file holds without `.git`: `plan.json`, supporting files and `README.txt`. Thinning force-pushes. Pushes from isomorphic-git carry no deltas, but each sync is small, and GitHub repacks on its side.
- **A Cloudflare Worker,** stateless and holding no plans, because GitHub's git endpoints and token endpoint don't accept browser requests. It:
  - exchanges sign-in codes for tokens, holding the client secret, and refreshes tokens;
  - proxies git's smart HTTP requests (`info/refs`, `git-upload-pack`, `git-receive-pack`) to github.com only, for the app's own origins only, passing the user's token through without storing it.
- **A GitHub App rather than an OAuth app,** so that users grant access to chosen repositories only, with Contents read and write. Its tokens expire after 8 hours and are refreshed.
- Recreating commits through GitHub's Git Data API was ruled out: GitHub limits requests that create content to about 80 a minute and 500 an hour, and each commit needs about three.
- Treating the plan file as the store on GitHub too was considered: simpler, and the same as Drive, but github.com would show only a binary file.

## Several windows

Decided on 2026-12-05: views and dialogs may later be popped out into their own windows, at least in the desktop app, and two tabs may open the same plan. Each plan has **one owner**: the window that holds the plan being edited, the copy in browser storage and the sync. Nothing else writes to the copy.

- **Child windows sharing the owner's JavaScript** (a browser pop-out from `window.open`, drawn into by the main window with React) use the owner's `PlanDocument` directly, and need no sync. The views must then use the window they're in, not the global `window` and `document`. Whether Tauri can open such windows is to be found out.
- **Windows with their own JavaScript** (Tauri's own windows, a second tab) follow the owner over a channel such as `BroadcastChannel` or Tauri's events: the owner sends the plan as JSON after each change, applied as a history replacement, and followers send edits back, naming their targets by path (`targetPaths.ts`). Undo and redo are asked of the owner.
- A Web Lock per plan chooses the owner (built). Until followers are built, another tab or window shows GitHub's version, read through GitHub's API without touching the copy, with a notice that the plan is open elsewhere and changes there aren't saved, and "Use it here" to take the lock over. Later it follows the owner instead.
- **Each repository's copy has its own browser database** (built, 2026-12-05). LightningFS lets one tab use a database at a time, holding a lock while it works, and the others wait for it without saying so, for up to 10 minutes. With every copy in one database, two tabs blocked each other even with different plans open, and undo or redo seemed to do nothing while the other tab held it. Copies kept in the earlier shared database (`myhome-plans`) are no longer used, so each plan is cloned again once.
- Taking over doesn't take the database's lock from the other tab, which might be in the middle of writing; that tab gives it up once it stops syncing. Without Web Locks (pages not served over HTTPS or from localhost, such as a phone on the dev server), there is no owner check.

## Protecting data

- Loading ignores unknown properties and invalid items, and saving then drops them. That would silently delete hand-edited data, or data from a newer version of the app. If loading gives warnings, the original is committed as it was. Automatic saving then stays off until the user agrees to what would be lost.
- **Format version (built 2026-12-05, except reloading after a deployment):**
  - The plan has a format version, increased only for changes that older versions of the app would misread.
  - Each increase has an upgrade step, run on the plain JSON when a plan is read; a plan from GitHub is upgraded in a commit of its own, at which undo stops. See `as-built.md`.
  - The app never saves a file newer than it understands: syncing stops with a notice to reload.
  - An open tab reloads after a deployment, before it saves.
- **Plans that don't survive a round trip (built 2026-12-16):** new optional properties don't change the format, so an older version of the app reads such a plan as valid and leaves out what it doesn't know. On 2026-12-16 a tab running a build from before concrete slabs opened the user's plan and saved it as "Save earlier changes", without the building's height above ground, the level's slab or the garage's floor offset. So `Plan.fromJson` now writes the plan it read back out and compares it with the file after upgrading (ignoring key order and the format version); if anything was left out, `Plan.format.incomplete` is set. From GitHub, such a plan is treated like one in a newer format: whether opened, brought in from another device, or restored by undo or redo, syncing stops for good, saving nothing, with a notice to reload.
  - Chosen over increasing the format version for every schema addition: that would also have stopped the save, but parallel branches would each claim the next version, every addition would need an upgrade step and commit, and it depends on remembering to do it. The round trip catches only real losses, including a known property with a value this version doesn't know.
  - It also stops syncing for a plan with data that isn't valid, such as from editing the JSON by hand, as saving would lose that too. Such a plan has load warnings saying what was left out; it has to be corrected on GitHub, or GitHub's version replaced.
  - It depends on every plan the app writes coming back the same when read; a test checks this for the sample plan.
- **Editing the JSON in the app (File > Edit JSON):** checked with the plan's own validation before it is applied.

## Findings

- Saving the test plan reproduces its file exactly (`formatPlanJson`), so diffs show only real changes. It is 44 KB, and takes about 45 ms to format and 4 ms to load.
- The app holds one `Plan` for its lifetime, imported from the test data at build time. It can't open or replace a plan. Selection and open editors refer to the plan's objects.
- Edits apply to the plan in memory at once; downloading the JSON is the only output. There's no undo.
- The Tauri project is a bare shell: no file access, and no content security policy.

### Delta spike (2026-12-04)

The test plan was given 15,000 simulated edits: 75% changed one or two numbers, 7% changed a name, and the rest added or removed a small object, with the plan kept near its own size (43.6 KB on average). Each version was formatted as the app formats it and committed with isomorphic-git 1.45, with trailers in the messages. Packs were then written by isomorphic-git and by a prototype writer of ours (about 190 lines, encoder and pack writer), and checked with git 2.43. Times are from Node on the desktop, reading files from disk, not a browser or phone.

| Pack for 15,000 commits    | Size    | Read a random old version | Open: read the latest plan |
| -------------------------- | ------- | ------------------------- | -------------------------- |
| isomorphic-git's own       | 84.6 MB | 0.9 ms                    | 177 ms                     |
| Ours, chains of up to 50   | 6.6 MB  | 1.5 ms                    | 26 ms                      |
| Ours, chains of up to 250  | 5.4 MB  | 3.4 ms                    | 22 ms                      |
| Ours, chains of up to 1000 | 5.2 MB  | 12 ms                     | 20 ms                      |
| git `gc --aggressive`      | 6.5 MB  |                           |                            |

- All of our packs passed `git fsck --full --strict`, and `git log -p` showed the changes.
- **Git reads a repository without `config`:** one holding only `HEAD`, `packed-refs`, `refs/` and the pack.
- **The plan's deltas averaged 69 bytes.** Commits (about 190 bytes each, 2.8 MB) and trees (about 83 bytes each, 1.2 MB) now dominate. Git stores them no smaller, so about 0.3 KB per commit is the floor.
- **Pack index:** 1.26 MB for 45,000 objects. isomorphic-git takes about 6 s to build one, against 0.8 s for git.
- **The simulated edits are kinder than real ones.** Most changed one line, whereas renaming an ID that is referenced in many places, or a change to the formatting, changes many lines.
- The spike's code was not kept in the project.

## Stages

Each is useful alone.

1. **Opening and replacing plans (built on 2026-12-04):**
   - a document layer around `Plan`, with selection restored by path;
   - the format version;
   - File → Open… for JSON files.

   The existing load-warnings notice already says what downloading would drop. Keeping the original and turning automatic saving off come with automatic saving.

2. **History on the device:**
   - isomorphic-git in a worker, over browser storage;
   - a commit for every change, with messages;
   - undo and redo.

   Plans then survive the tab being closed, which matters on phones.

3. **The plan file:**
   - reading and writing the zip, with open, save and download;
   - the cut-down `.git`, `mimetype` and `README.txt`;
   - noticing outside edits;
   - our pack writer, with deltas and indexes, and incremental packs;
   - supporting files stored once, when there are any.
4. **History screen:**
   - a list of versions grouped by session or day, loading more on scrolling, with named versions given prominence;
   - preview, restore and naming;
   - the JSON editor.
5. **Desktop:**
   - Tauri file access and dialogs;
   - the file association, recent plans and watching the file;
   - a content security policy;
   - a Windows build.
6. **Cloud storage:**
   - the first sync target, with sign-in;
   - background upload and the check for concurrent saves;
   - merging by object;
   - thinning;
   - hosting the static app over HTTPS (done: Cloudflare, see hosting.md).

Merging, thinning, undo across merges and writing the file need thorough automated tests, including a crash part-way through a save. Each pack and zip written should be read back with real git in tests.

## Proof of concept: GitHub (built)

GitHub is the only storage for now, built so that others can be added. It counts as a proof of concept until it is seen working.

1. **The Worker (built on 2026-12-04, deployed by the user):**
   - It's in `worker/`, with its own `package.json`; `worker/README.md` covers running, registering the GitHub App and deploying.
   - Unit tests run with the app's.
   - Locally under `wrangler dev`, isomorphic-git cloned a public GitHub repository through it.
   - The user deploys it to a free `workers.dev` address, with the GitHub App's client ID and secret, and the allowed origins, as Worker secrets.
2. **The GitHub App:** registered by the user.
   - Permissions: Contents read and write, and Metadata read.
   - Callback addresses: the dev server and the hosted app.
   - Token expiry on, and no webhook.
   - The plan's repository is created by the user, who installs the app on it.
3. **Opening and replacing plans** (stage 1, built): the app can swap its `Plan` for one loaded from elsewhere.
4. **Sign-in and opening (built on 2026-12-04; working from a PC and a phone on 2026-12-05):**
   - sign in and choose a repository the app is installed on;
   - clone it into browser storage;
   - load `plan.json`, or start it with the plan open now.
5. **Commits and sync (built and working, as above):**
   - commit every change, with a message describing it, such as "Move wall12";
   - commit each action, once its changes pause for half a second or another action starts, push 2 seconds after the last commit, when the page is hidden, and every minute after a failure;
   - fetch when opening, and reopen the last repository on starting.

   - fetch every 30 seconds while the page is showing, and when it is shown again, moving on to GitHub's version when this device has nothing of its own waiting.

   If both GitHub and this device have moved on, syncing stops, offering to download this device's version and to use GitHub's version instead. Merging by object comes later. Each commit's message describes its action (built).

6. **Undo and redo (built):** reversing commits, with `Undoes:` and `Redoes:` trailers naming the commit acted on, and the undo and redo lists rebuilt from the history. One list is shared by all devices, whichever made each change, as with reverting a commit in git. See `as-built.md`.

PKCE and `crypto.subtle` need a secure context. The phone reaches the dev server over plain HTTP, so it signs in without PKCE, which GitHub allows with the client secret held by the Worker.

## Open questions

1. **The file extension:** decided: `.myhome` (2026-12-20).
2. **Thinning's numbers.**
3. **Undo of commits already uploaded:** decided: always a reversing commit, so history is never rewritten. Undo works back through the shared history in order, whichever device made each change, so restoring the plan before an action never loses a later one (decided 2026-12-05). Commits don't record the device; that can be added if a use for it arises.
4. **Whether the test plan may stay in the app's repository as test data,** as it holds the house's location.

## Alternatives considered

- **A server holding a git repository** (axum in Rust, with a crate shared with Tauri via libgit2), on the cluster.
  - Good for one person keeping a plan at home.
  - Cloud storage still needs whole-file uploads, and serving others would mean holding their tokens.
  - The client-side design lets a server sync helper be added later without changing the file format.
- **GitHub's API straight from the front end, with no git on the device:** simple for GitHub alone, but doesn't cover other storage or local files.
- **A serverless function (Cloudflare Worker with a Durable Object, or AWS Lambda) between the app and GitHub:**
  - Gives proper sign-in, keeps tokens off devices and allows live updates.
  - Can't hold a repository itself.
  - Chosen for GitHub sign-in and as the git proxy, but not as a store.
  - Lambda needs too many other AWS services for this.
- **Full snapshots of the plan in the zip:** inspectable with no tools, but merging would need a common ancestor, which turns this into a home-made git.
- **Automerge (a CRDT):** merges automatically and allows live co-editing. But its file is unreadable without the library, and "no conflicts" still allows merges that are valid but wrong. Worth revisiting only for live co-editing, as a sync layer over this format.
- **Fossil:** a whole repository in one SQLite file, but few people have its tools.
- **A git bundle instead of `.git`:** git's own single-file format, compact and safe. But it needs `git clone` before anything can be seen, and is opaque without git.
- **A full `.git` in the zip:**
  - Holds clutter.
  - Hooks and config in a shared file can run commands when someone uses git in it.
- **libgit2 compiled to WebAssembly, for deltas:**
  - Mature, and writes deltas as git does.
  - Probably a megabyte or more to download.
  - Threads would need cross-origin isolation, which could block the LINZ basemap tiles.
  - Needs a C wrapper of our own and Emscripten in the build.
  - GPL v2 with a linking exception.
  - Kept as the fallback if our own writer proves hard to keep right, or if we need much more of git.
- **Separate files in a cloud folder instead of one file:** avoids re-uploading the whole file. The single file was preferred for portability, and background upload keeps the cost acceptable.
