# Choosing where a plan is kept: This Device and Google Drive

Agreed with the user on 2026-12-20. Stages 1 and 2 are built. It builds on plan-storage.md, which covers the plan file, the history and syncing in general, and adds This Device and Google Drive to GitHub.

## Summary

- **This Device** has two options: **In this browser** (the default, everywhere) and **A file on this computer** (where the browser allows it: Chrome and Edge).
- **Google Drive** keeps each plan as one `.myhome` file. A folder holding the same contents was considered, and dropped for now (below).
- All of them save automatically, with undo, redo and history, as GitHub does now. The app always works on a git repository in browser storage, and each choice is only somewhere that repository syncs to. "In this browser" syncs to nowhere.
- One dialog covers every choice, with help text for each.

## This Device: the options

| Option                             | Works in              | Can be lost by                                                        | Other devices            | Verdict                                         |
| ---------------------------------- | --------------------- | --------------------------------------------------------------------- | ------------------------ | ----------------------------------------------- |
| Browser storage (IndexedDB)        | Every browser         | Clearing site data; Safari, after 7 days of browsing without visiting | No                       | **Default**                                     |
| A real file, saved in place        | Chrome and Edge only  | Only what would lose any file                                         | By copying or syncing it | **Offer where it works**                        |
| Download and open                  | Every browser         | Forgetting to download                                                | By copying it            | **Keep, for backups and sharing**               |
| The browser's private files (OPFS) | Every current browser | The same as IndexedDB                                                 | No                       | No: the user can't see them, so no gain         |
| A folder on this computer          | Chrome and Edge only  | Only what would lose any file                                         | By copying it            | Not now: for developers, and GitHub serves them |
| Desktop app (Tauri)                | Desktop               | Only what would lose any file                                         | By copying or syncing it | Later, using the same plan file                 |

**Why browser storage is the default:** it needs no account, permission or decisions, it works on phones, and it is nearly built, being what GitHub plans use already. Its weakness is that people don't expect clearing their browser's data to delete their work. So:

- ask the browser to keep the data (`navigator.storage.persist()`), which Chrome and Safari decide on without asking the user;
- say plainly in the help text that it can be lost;
- show when a copy was last downloaded, and suggest one after a lot of changes since, in the save indicator's panel rather than a pop-up;
- in Safari, say that the plan may be deleted, as it isn't certain that asking to keep the data prevents that.

**Why a real file too:** it is the only option here that behaves as people expect, and it can sit in a folder that is already backed up. The browser remembers the file, but may ask for permission again on each visit; Chrome offers "Allow on every visit". Until permission is given, the plan opens from the browser's copy and changes wait there. Chrome on Android also has this feature now, but it is offered only on computers until tried there.

## Google Drive: one file

The plan is kept as one `.myhome` file, as in plan-storage.md, "The file". It is easy to copy, move and share, and is replaced whole, so little can go wrong; the cost is that each save uploads all of it.

**A folder of the same contents, unpacked,** was planned as a second option and dropped for now (2026-12-20). It would upload less each time and show its contents in Drive. But the limited permission, `drive.file`, lets the app see only files it made or the user picked, and choosing a folder doesn't give access to the files in it. So a copied or shared folder probably couldn't be opened, and moving or replacing a file inside could break the plan. Full Drive access would fix this, but needs Google's restricted-scope review and a security assessment.

**Saving safely:**

- **Drive's current API has no documented way to refuse an upload if the file has changed.** This was left open in plan-storage.md. So the app checks the file's revision just before uploading, and looks at the revisions again just after. If another device saved in between, its version is still in Drive's revisions (kept about 30 days), so it is fetched and treated as a divergence, as with GitHub. Nothing is lost silently.
- **Timing:** committed on the device after each action, as now. The file is uploaded 15 seconds after changes pause, at most once a minute while they go on, and when the page is hidden. Drive is checked for changes every 30 seconds while the page shows. Numbers to be tuned.

## Signing in to Google

| Way                    | For the user                                                                    | Server                                  |
| ---------------------- | ------------------------------------------------------------------------------- | --------------------------------------- |
| In the browser only    | Must click to renew access whenever it runs out, about hourly, so saving pauses | None                                    |
| **Through our Worker** | Stays signed in, until access is withdrawn or isn't used for 6 months           | Adds the client secret, storing nothing |

**Decided: through the Worker,** as GitHub's sign-in works. It changes one line in plan-storage.md, which expected Google to need only the browser: that is possible, but not with saving in the background. Tokens stay on the user's device, and plans go directly between the browser and Google.

Commits for This Device and Drive are by "MyHome" with no email address, so a plan given to someone doesn't carry one, and the app needn't ask Google who the user is.

**What the user (George) has to do:**

- make a Google Cloud project, turn on the Drive API, and register the app's addresses;
- put the client secret in the Worker;
- publish the app's consent screen as "In production": while it is in "Testing", people are signed out every 7 days;
- provide a short privacy page, for Google's basic verification. Until verified, there is an "unverified app" warning and a limit of 100 users.

Google isn't expected to accept the phone's plain HTTP dev address, so Drive would be tried on the phone through the hosted app.

## The interface

**File menu:** New…, Open…, Keep somewhere else…, Download a copy. "Open from GitHub…" goes into Open…. The start screen has New plan and From GitHub, and a list of recent plans wherever they are kept, which is also how plans in the browser are found, renamed and deleted.

**The dialog** lists every place as a radio button: in this browser, a file on this computer, Google Drive and GitHub, each with its help text always visible beneath, rather than behind an icon. A file on this computer stays listed where the browser doesn't allow it, saying why. Places not built yet are left out.

**Keep somewhere else…** copies the plan and its history to the new place and carries on there.

**The save indicator** names the place: "Saved in this browser", "Saved to Google Drive", "Saved on this device; sign in to Google to sync".

**Address:** `plan=browser:<id>` (built) and `plan=drive:<id>`, beside `plan=github:`. A `browser:` address works only in the same browser.

### Help text

> **Where should this plan be kept?**
> MyHome saves your changes as you make them, wherever you keep the plan. You can move it later.

**This device**

> **In this browser** (simplest)
> No account needed, and your plan isn't uploaded anywhere. You can only open it in this browser on this device. If you clear your browser's data, or lose this device, the plan will be gone, so download a copy now and then. _(The advice to download waits for stage 3, as copies can't be opened until then.)_
>
> _Added in Safari:_ Safari may also delete the plan if you go a week without opening MyHome.

> **A file on this computer**
> Saved to a file you choose, such as in your Documents folder. You can back it up, copy it or email it like any other file. Your browser may ask for permission to use the file when you come back.
>
> _Where unavailable:_ This browser can't save to a file directly. Use Chrome or Edge on a computer, or keep the plan in this browser and download copies.

**Google Drive**

> Saved to your own Google Drive, so you can open it on any device where you sign in. MyHome can see only the files it makes and any you choose for it, not the rest of your Drive.

> The plan, its pictures and its history of changes are kept together in one file, which is easy to copy, move or share.

**GitHub**

> For people who already use GitHub. Saved to a repository you choose, where you can see every change.

**When keeping the plan somewhere else**

> Your plan and its history will be copied to the new place, and changes will be saved there from now on. The old copy stays where it is, but won't be updated.

**When downloading a copy**

> Includes the plan's history, so whoever you give it to can see earlier versions, including things you've removed.
> ☐ Leave out the history

A plan that was on GitHub has the user's name and email address in its history, so leaving the history out matters most there.

## How it is built

- **Split `GitHubSync` and `PlanRepository`** (built) into the parts that don't depend on GitHub (committing, the queue, undo and redo, the repository in the browser) and a small interface for a place to sync to: fetch, push, and what to call it. GitHub becomes the first of these.
- **A plan file is read as a git remote:** its packs are copied into the browser's repository and its latest version set as the remote branch. Working out whether a device is behind, ahead or diverged, and what happens then, is the code used for GitHub.
- **Existing GitHub copies keep their browser databases,** so nothing is cloned again and unpushed changes aren't lost.
- **One tab saves a plan at a time,** with the lock used now. Another tab shows the latest version it can read.
- **The plan file** is as in plan-storage.md. A small zip library is needed (`fflate` proposed).
- **History size:** our own pack writer, with deltas, isn't built. isomorphic-git's packs take about 5.6 KB a change against 0.4 KB for ours, so 1,000 changes would be about 6 MB rather than 0.4 MB, uploaded whole each time. So our writer comes before Drive, though not before This Device.
- No changes to `schema.json` or the format version.

## Stages

Each is useful alone, and is committed separately.

1. **Separate syncing from GitHub (built 2026-12-20).** No visible change.
2. **In this browser (built 2026-12-20):** the new dialog, New plan, recent plans, and the help text. Opening JSON files was removed, as the user didn't want it at the top level; it may come back as an advanced or import option.
3. **The plan file:** Download a copy, in place of Download JSON, and opening `.myhome` files, then A file on this computer.
4. **Our pack writer.**
5. **Google Drive:** sign-in through the Worker, listing the app's plans, saving, and Google's file picker for plans shared by others.

Moving a plan between places comes with stage 2, and gains each place as it is added.

Tests: plan files read back with real git; Drive replaced by a fake that can fail part-way, be slow, or have another device save at the worst moment; and saving to a file tried in Chrome.

## To find out first

Small trials before stage 5, as the documentation found doesn't settle them:

1. Whether a second device, signed in to the same account, can list and open the app's files (expected, as the app made them).
2. What happens to the app's access when Drive for desktop changes a file, as many editors replace the file rather than change it.
3. Whether the revision check catches two devices saving at once.

## Not included

- Merging changes made on two devices at once: syncing stops and asks which to keep, as with GitHub now.
- The history screen, named versions and thinning.
- OneDrive. The interface in stage 1 leaves room for it.
- Using the app with no internet: the app itself has to load first.

## Decided

On 2026-12-20: plans on Google Drive are files, not folders; the extension is `.myhome`; Google sign-in goes through our Worker; and This Device comes before Google Drive.

**For reference, draw.io** (app.diagrams.net) lets people choose where each diagram is kept in much the same way: device, browser, Google Drive, OneDrive, GitHub or GitLab. It [remembers the place last used](https://www.drawio.com/docs/manual/storage-location-select/), which is worth copying. Its "Decide later" isn't needed here, as a new plan can start in the browser and be moved.

## Sources

Checked 2026-12-20, from search results rather than by reading each page in full:

- [Drive permissions](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) and [a Google answer on picked folders](https://groups.google.com/g/google-apps-script-community/c/_W-NKbttfbo)
- [Renewing access in the browser](https://developers.google.com/identity/oauth2/web/guides/use-token-model), [when refresh tokens expire](https://developers.google.com/identity/protocols/oauth2) and [publishing status](https://support.google.com/cloud/answer/15549945?hl=en)
- [Drive revisions](https://developers.google.com/drive/api/reference/rest/v3/revisions) and [`files.update`](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update)
- [When browsers delete stored data](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- [Which browsers can save to a file](https://caniuse.com/mdn-api_window_showsavefilepicker) and [keeping permission for it](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)
