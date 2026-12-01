# GitHub Workflows

## Pull request snapshots

`pr-snapshot.yml` builds and publishes a Hilla snapshot for a single pull
request, so a change can be tried out in an application before it is merged.
It is adopted from the workflow of the same name in
[vaadin/flow](https://github.com/vaadin/flow/blob/main/.github/workflows/pr-snapshot.yml).

The build is opt-in per pull request: add the `snapshot build` label and it
starts, and every commit pushed while the label is there republishes the
snapshot. Removing the label stops that.

A snapshot has two halves that have to match:

- The TypeScript packages in `packages/ts` are published as
  [pkg.pr.new](https://pkg.pr.new) previews of the head commit, such as
  `https://pkg.pr.new/vaadin/hilla/@vaadin/hilla-frontend@<full commit sha>`.
  They are published in one call, so their dependencies on each other point at
  the previews of the same commit.
- The Java artifacts are deployed to the Maven snapshot repository. The
  `hilla` jar lists the TypeScript packages Flow adds to an application, and
  the snapshot lists them at the URLs of those previews instead of at the
  version in `packages/ts`, which nobody published.

The Maven version comes from the branch name — everything up to the last slash
is dropped, so `fix/my-thing` on a `25.4-SNAPSHOT` branch publishes
`25.4.my-thing-SNAPSHOT`. That is the scheme the feature branch snapshot builds
of the other Vaadin repositories use, and the workflow uses it to find their
snapshots of the same branch name:

- When the Maven snapshot repository holds a Flow snapshot of that version
  (`flow-bom` `25.4.my-thing-SNAPSHOT` for a branch that builds against Flow
  `25.4-SNAPSHOT`), the snapshot is built against it instead of the Flow
  version of the branch.
- When it holds a Flow Components snapshot of that version and
  vaadin/flow-components has a branch with exactly the same name as this one,
  prefix included, the workflow reads the npm versions of the components from
  that branch and pairs the snapshot with it. Without such a branch it does
  not pair at all, even if the Flow Components snapshot exists: the component
  npm versions then come from the branch of the platform, and the comment
  leaves the `flow-components-bom` import out rather than hand out components
  the Hilla packages were not built with. A Flow Components branch that pins
  npm versions nobody published fails the TypeScript build here as well.

The workflow comments the version on the pull request, with a copy-pasteable
`hilla-bom` import, the `flow-bom` and `flow-components-bom` imports of the
snapshots it was paired with, and the matching `vaadin-bom` import
(`25.4-SNAPSHOT` for the branch above) last, in the order Maven needs for the
snapshots to win. It edits the same comment on every rebuild.

Flow writes the preview URLs to `package.json` only where it has no version
of its own there yet. An application that already has `@vaadin/hilla-*`
versions keeps them, and that includes the previews of an earlier build of the
same pull request: Flow does not replace a URL it wrote before, because it
cannot compare it as a version. So on every rebuild, not just the first one,
the `@vaadin/hilla-*` entries have to be removed from both `dependencies` and
the `vaadin` section of `package.json` for the application to pick up the new
previews. Removing them from `dependencies` alone leaves the packages out
altogether, as Flow then finds its own record in the `vaadin` section and adds
nothing. `-U` only refreshes the Maven half.

Dropping the prefix means the version is only as unique as the part of the
branch name after the last slash: `fix/npe` and `issues/npe` both publish
`25.4.npe-SNAPSHOT`, and the later build replaces the earlier one without
warning.

Publishing needs the credentials, and GitHub only hands secrets to pull
requests from a branch of this repository. That is also what limits who can
trigger a snapshot: pushing such a branch takes write access. Labeling a pull
request from a fork does nothing. The build also runs only in `vaadin/hilla`:
a copy of the repository publishes no snapshot, even with the credentials.

Configuration:

| Name | Kind | Purpose |
|---|---|---|
| `SNAPSHOT_USERNAME` | organization secret | User the snapshot is deployed as, shared with the other builds that publish. |
| `SNAPSHOT_PASSWORD` | organization secret | Its password or token. |
| `MAVEN_SNAPSHOT_DEPLOY_URL` | variable | Address the snapshot is uploaded to, which is the deploy endpoint of the repository rather than `MAVEN_SNAPSHOT_READ_URL` below. Pointing this at the read address is refused with a 403. |
| `MAVEN_SNAPSHOT_READ_URL` | variable (optional) | Address the pull request comment tells people to resolve from, and the one the Flow and Flow Components snapshots are looked up in. Defaults to `https://maven.vaadin.com/vaadin-prereleases`. |

The [pkg.pr.new GitHub App](https://github.com/apps/pkg-pr-new) has to be
installed for this repository, or the npm publish fails. The `snapshot build`
label has to exist in the repository for it to be selectable.

## Cherry-picks

`cherry-pick.yml` picks every merged pull request labelled `target/<branch>`
onto that branch and opens a `(CP: <branch>)` pull request for it, using the
cherry-pick action of
[vaadin/github-actions](https://github.com/vaadin/github-actions/tree/main/cherry-pick).
It runs on every merge into `main` and every three hours, which catches pull
requests merged into a maintenance branch and labels added after the merge.
Claude resolves conflicts; a pick it resolved gets the `ai-resolved-conflict`
label, and one that cannot be done gets `need to pick manually <branch>`.
A pick can be stacked on another pick that is still open, in which case its
pull request targets that pick's `cherry-pick-*` branch, and GitHub moves it to
the maintenance branch once the pick below it is merged.

`auto-merge.yml` runs every hour and approves and enables auto merge for the
picks that went through cleanly and whose checks have passed. It leaves out
picks with `ai-resolved-conflict`, which need a review by a person, and picks
still stacked on another one, which the next run takes once they have moved to
their maintenance branch. Both workflows are adopted from
[vaadin/flow](https://github.com/vaadin/flow/blob/main/.github/workflows/cherry-pick.yml)
and the other Vaadin repositories.

Configuration:

| Name | Kind | Purpose |
|---|---|---|
| `CHERRY_PICK_ENABLED` | variable | Set to `true` to run the cherry-picks. Without it the workflow skips its job, so it can be switched on in the same step as whatever picked the pull requests before is switched off. |
| `CHERRY_PICK_TOKEN` | secret | Token of `vaadin-bot` that pushes the picks and opens their pull requests, see the [action](https://github.com/vaadin/github-actions/tree/main/cherry-pick#token). |
| `FLOW_ANTHROPIC_API_KEY` | secret | Lets Claude resolve conflicts. Without it, every conflicting pick is left for manual picking. |
| `VAADIN_BOT_TOKEN` | secret | Reads the auto merge script from `vaadin/platform-build-script` and enables auto merge. |
| `VAADIN_REVIEW_BOT` | secret | Approves the picks, from an account other than `vaadin-bot`. |
