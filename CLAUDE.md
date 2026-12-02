# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Dev environment

The toolchain (node, pnpm, gettext for `msgmerge`) comes from the nix devshell in `.nix/`, pinned by `.nix/flake.lock`. Nothing is installed globally.

- With direnv: run `direnv allow` once; the shell loads on `cd`.
- Without direnv, or from a worktree/agent shell: prefix commands with `nix develop path:$PWD/.nix --command`, e.g. `nix develop path:$PWD/.nix --command pnpm build`.
- The pnpm version in `.nix/flake.nix` must match `packageManager` in `package.json`; otherwise pnpm downloads the pinned version itself. pnpm settings (overrides, patches, allowed build scripts) live in `pnpm-workspace.yaml`.
- Change tool versions in `.nix/flake.nix`, then `nix flake lock path:$PWD/.nix`. Commit both files.

## Commands

All of these run inside the devshell.

```bash
pnpm install      # Install dependencies
pnpm dev          # Start dev server (builds messages first, then vite)
pnpm build        # Production build (tsc + vite)
pnpm preview      # Preview production build
pnpm gt           # Extract + update + build i18n message files
pnpm lint         # oxlint with type-aware rules (.oxlintrc.json) and the repo's own (scripts/oxlint-plugin.js)
pnpm fmt          # Format with oxfmt (.oxfmtrc.json)
pnpm vitest run   # Unit tests
pnpm test:coverage # Unit tests with v8 coverage of cpp-core and cpp-arknights, written to coverage/
node scripts/farm-failure.js [file] # Read a failed farm plan's 求解数据 (stdin without a file) and solve it again
```

## i18n Workflow

UI strings use gettext via `gt.gettext()`, `gt.pgettext(context, text)`, and `gt.ngettext()`. The default locale is `zh_Hans` (Chinese); translations live in `/po/`.

After changing any user-facing strings, run:

1. `pnpm gt` — extract new strings and rebuild message templates
2. Translate the updated `.po` files in `/po/`
3. `pnpm gt` again — compile translations into runtime `.json`
4. Commit

## Architecture

**Multi-game toolbox** — Closure++ supports gacha games through a plugin system; Arknights is the only one left. A game whose support was removed is listed in `retiredGames` (`src/games.ts`): its URL renders `RetiredGame`, which only exports or clears the stored user data and links to an archived build and the source it was built from.

**Stack**: React 19 + Jotai (state) + BlueprintJS 6 (UI) + Vite + TypeScript (strict).

### Game plugin system

Each game provides two things registered in `src/games.ts`:

- **GameAdapter** (`src/pkg/cpp-{game}/GameAdapter.ts`) — implements `IGameAdapter`: data fetching, region configs, character/item definitions, and the presets of the 「更多视图」 menu: `getPredefinedQueryGroups()` names their groups in menu order, and a preset's `segments` put its other versions on the same row
- **GameComponent** (`src/components/{game}/index.tsx`) — game-specific UI components (character status, importers, filters), and the sidebar panels (`sidebarPanels`) that follow the shell's own 「关于」, which always comes first; see `src/components/Sidebar.tsx`. Clicking a character opens its dossier, a drawer on the right that shows one tab at a time: the shell's own 「练度」 is always the first page, and the game's `dossierSections` follow it; see `src/components/CharacterDossier.tsx`. Characters drawn by a sidebar panel or its pop-out window open the dossier through `useOpenCharacterDossier()`, which toggles it like a click in the list; `useShowCharacterDossier()` opens it without ever closing it, for links to something inside the dossier. Both take `{ section }` to open on a given page; the skins panel opens the 「时装」 page this way. Anything that opens a card where it is clicked (a skill, a module, an item, a stage) is wrapped in `PeekTrigger` (`src/components/Peek.tsx`): the shell brings the item card, the game registers its own kinds in `peekKinds`, and a card can be pinned to the board on the right. A card is 344px wide; the game's stylesheet can size one of its kinds through the card's `data-kind` (Arknights fits the stage card to its content). The item card fits its content up to 344px while it pops up and is 344px once pinned; text in it that follows the hovered synthesis button stacks every button's version in one cell (`EachTimes` in `src/components/ItemPeek.tsx`), so hovering never resizes the card under the pointer. An item drawn as a tile with its quantity on it (the 养成成本 page, the farm area's icon view) is an `ItemTile` (`src/components/ItemTile.tsx`). To frame an entry in the dossier or a panel after jumping to it, request it through `src/components/focusFrame.ts` and call `useFocusFrame` on the entry. A game can add notes under a task's name in the task list with `taskNotes`; clicking one can open the dossier on a page and frame an entry there. Arknights writes the game mission that unlocks each of a special operator's tasks this way. A tag to the right of a task's name comes from `TaskTag` and stays visible when a long name is cut short; Arknights' 「任务 n/m」 on a module's unlock opens the dossier's 模组任务 page and frames that module. The import result dialog shows its own 角色, 目标 and 道具 pages; `useImportDiffTabs` adds the game's after them (Arknights: 时装, the skins an import added and removed). A sidebar panel can narrow the character list to a set of characters through `rosterPinAtom` (`src/components/rosterPin.ts`); the pin lapses when the list's view, search or quick filters change, and its `key` tells the panel which of its entries is pinned (the 公招 panel's combinations). The quick filters (`quickFilters`) can follow what the view's query expands: `quickFiltersByJoin` gives a sub query its own set, `QuickFilterBuilder` is told the join, and values of another set stay in the parameters without applying; see `src/components/quickFilters.ts`. The 练度图 draws the characters of the list, or the ones selected in it, in the list's order and deduplicated, into one PNG or SVG. It opens from 导入/导出 › 练度图… for the whole list and from the list's selection bar for the selection, reading both from `listedCharactersAtom` (`src/components/listedCharacters.ts`), which the list writes. The shell lays out the grid, names, header and footer in `src/components/rosterImage/`, and the game draws avatars and status cells through `useRosterImagePainter`. Both come out as the scene nodes of `rosterImage/scene.ts`, which `paintScene` (canvas → PNG) and `sceneToSvg` render alike. The image is light or dark (配色), following the app's theme until one is picked. The scheme changes colours only, never the size or the layout: both leave the QR code's quiet zone around it, and the dark one fills it with a white plate. The painter can also name toggles of its own for the dialog (Arknights: 显示潜能, which follows the list's setting until changed there and never changes the list's). Both choices are kept with the dialog's other settings in `cpp_roster_image`.

Games are code-split via dynamic imports. The URL path (`/{game}/{profile}`) determines which game loads.

### Core flow

`main.tsx` (routing) → `entry.tsx` (init GameAdapter + DataManager) → `Cpp.ts` (Jotai store, preferences) → `App.tsx` (shell UI) → game-specific components via `useComponents()` hook.

### Data layer

- `DataManager` (per-game, in `src/pkg/cpp-{game}/`) handles region-aware data fetching and caching (`dccache` / localforage). dccache serves a stored copy that passes verification without asking the repo, and records a version as checked only once its data is stored, so an interrupted download leaves the copy in hand. A region's `optional` containers (Arknights: the penguin matrix and the two surveys) may be missing: a load that cannot get one commits without it and names it in the state's `missing`, every update tries it again (`UpdateResult.failed` carries its error while the rest are committed), and what reads it says it did not load and offers 重试 (`useMissingData` and `MissingDataState` in `src/components/MissingData.tsx`, which call `loadMissing()`; the 刷图 area asks the game through `useFarmNotice`)
- A container outside a region's `required` sources is fetched on demand: Arknights' skill, module, base skill and potential texts (`arknights-kengxxiao-details-<lang>`) load through `ArknightsDataManager.loadDetails()` the first time the status editor's (i) panel opens, a base skill view lists or a dossier's 基建技能 page shows, and zh_CN's skin sale windows from PRTS (`arknights-prts-skins`) through `loadPrtsSkins()` the first time the skins panel or a dossier's 时装 page shows
- The farm plan (`plan()` in `src/components/FarmList.tsx`, solved by `FarmPlanner` in `cpp-basic`) shows 线性规划失败 when the solver finds no plan or throws, with the model it gave up on and what that was built from (farm level, data versions, build commit, forbidden stages and formula tags) as one line of text to copy or to take to a GitHub issue (`src/components/FarmFailure.tsx`). `src/pkg/cpp-basic/farmFailure.ts` writes and reads that text, and `scripts/farm-failure.js` prints what it holds and solves its model again. A plan it found also carries what its stages have to bring of each item (`FarmPlanner.battleNeeds`) and the quantities it started from; the game draws buttons on it in the area's navbar with `FarmPlanActions`. Arknights' 「MAA」 lists the plan as MAA「库存保持」 plans to copy by hand, one per stage, each farmed up to what the plan expects to hold by then (`src/components/arknights/MaaDepotPlan.tsx`, chosen by `src/pkg/cpp-arknights/maaDepotMaintain.ts`)
- `UserData` lives in localStorage, managed by `UserDataAtomHolder` with immer-based undo/redo that keeps 10 steps. Display settings stored there are written with `modifyWithoutUndo` instead of `modify`, so they take no steps: today the list's column widths changed outside the query editor, which go into a saved view's own query or, for a game preset, into `presetWidths` under its 「更多视图」 row
- The plan order is `goalOrder`. Within a character, a game marks the tasks that move together with `Task.group` (Arknights: one skill's masteries, one module); `taskGroupOrder` keeps their order per character, and `generateTasksForCharacter` takes it as `groupOrder` (see `orderGroups`). Both orders are dragged in the 计划 view and the task list (`src/components/ListDrag.tsx`) or moved with the buttons in the context menus. Operators can be selected in every view of the operator list and in the task list (Ctrl/⌘- or Shift-click, a click on the empty ring a hovered row of the operator list shows on its avatar, a click on the drag handle, or the context menu), and where the plan order can be dragged they are dragged or moved together; while a list has a selection, a plain click on an operator toggles it instead of opening the dossier, until the selection is empty again; each list keeps its own selection, and the bar under it offers 全选 (`src/components/ListSelection.tsx`). An operator's goal is maxed out or cleared in one step from the status editor's 培养目标 row or the character's context menu, and a selection's from the list's selection bar (`PlanBatchButtons`) or the context menu of a selected row (`GroupPlanMenuItems`; all in `src/components/PlanActions.tsx`); they write `maxGoals` and `clearGoals`, which take a list of characters and make one undo step, and a batch's notice offers 撤销 until the user data changes again. As the operator list's rows are a snapshot, it queries again after a plan action, an undo or a redo (`listRequeryAtom`, `src/components/planBatch.ts`). A task's context menu completes that task alone (完成, 强制完成) or every task of its operator from the top of the task list down to it (完成至此, the range from `tasksUpTo`); all of them write `completeTasks`, one undo step
- Per-profile extras that are not user data (`src/pkg/cpp-core/profileExtras.ts`) live in IndexedDB (`cpp_extras`), one record per profile; today only the 森空岛 snapshot (`skland`). They are outside undo/redo, travel in the `@orz/cpp/dump` export as `extras`, and are deleted with the profile's data
- Data schemas in `src/pkg/cpp-data-schemas/` define external data source structures

### Key packages in `src/pkg/`

| Package         | Purpose                                                    |
| --------------- | ---------------------------------------------------------- |
| `cpp-basic`     | Core interfaces (`IGame`, `IGameAdapter`, `DataManager`)   |
| `cpp-core`      | Shared logic (UserData atoms, Task solver, formula system) |
| `cpp-arknights` | Arknights adapter                                          |
| `gt`            | Gettext wrapper                                            |
| `dccache`       | Data container caching                                     |
| `blobcache`     | Image/asset variant handling                               |
| `zod`           | `zod/mini` with English error messages; import `z` here    |

### State management

Jotai atoms are the primary state mechanism. `Cpp.ts` creates the store with preference atoms (value type, farm goals, forbidden stages). Game adapters extend this with game-specific atoms. Undo/redo is built into the `dataAtom` via immer patches.

### Phone layout

Below 768px wide (`PHONE_QUERY` in `src/components/phoneLayout.ts`) `<html>` carries `cpp-phone` (set by `watchPhoneLayoutClass()` from `runCpp`) and the shell shows one area at a time: the five `section`s of `.App` (`data-area`) stack in place, all mounted, only the current one visible (`phoneAreaAtom`, kept in `cpp_phone_area`), and `PhoneTabBar` at the bottom switches 干员 / 任务 / 刷图 / 合成 / 材料 / 更多. 合成 has no `section` of its own: it shows the farm area (`phoneSectionOf`), whose body (`data-pane`) then shows the synthesis list instead of the stages; both lists stay mounted and keep their scroll. The sidebar's column is 更多 (`PhoneMore.tsx`): the data menu, the sidebar panels and the navbar's menus, each opening a page (`phoneMorePageAtom`) that holds the same menu component the navbar pops up; a panel fills the screen, and `useShowSidebarPanel` switches to 更多 and closes the dossier. `usePhoneLayout()` decides layout; `useCoarsePointer()` (`(pointer: coarse)`, any width) decides touch behaviour: a tap on a task opens its context menu, a long press on an operator opens theirs (`useLongPressContextMenu`, as iOS never fires `contextmenu`), a finger never resizes a column. A submenu has no room beside a row as wide as the screen, so the phone layout opens none, whatever the pointer: a click on a task opens its context menu there too, and a changelog entry's details expand under it (`src/components/LogList.tsx`). On a phone a selected operator (`ListSelection.tsx`) is tinted on its avatar and name cells only. On a phone the back key closes the top layer before it leaves the page (`phoneBack.ts`, run by `PhoneBack` in `App.tsx`). A row that scrolls sideways with its scrollbar hidden (the quick filters on a phone, the dossier's tabs) goes through `useScrollStrip` / `watchScrollStrip` (`src/components/scrollStrip.ts`): the side with more to see fades out, and a mouse's vertical wheel scrolls it sideways, so a narrow desktop window can reach the end too. On a phone the 材料 list draws each item as `ItemPhoneRow`: its quantity box is `[number][−][+]` (`ItemQuantityEditor`'s `stepper`, timings in `src/components/quantityStepper.ts`), which steps the box at once and writes the user data 0.6s after the last tap, so a run of taps is one undo step; its counters form a table whose columns are decided per category (`categoriesWithSynthesis`). Phone styles live at the end of `App.css`, under `.cpp-phone`, and take their colours from the theme tokens (see Theme).

### Theme

The theme is a setting of the device, like the UI language: `src/theme.ts` keeps it in `cpp$theme` (`system`, the default, follows `prefers-color-scheme`; `light`; `dark`) and puts Blueprint's `bp6-dark` (`Classes.DARK`) on `<html>` when it is dark. An inline script in `index.html` does the same before the first paint; `src/theme.test.ts` keeps the two in step. The switch is `ThemeButton` before the language button, and 更多 › 外观 on a phone (`src/components/ThemeMenu.tsx`). The app's own stylesheets take text colours from Blueprint's `--bp-typography-color-*` and everything else from the tokens in `src/theme.css`: the page and opaque fills `--cpp-surface`, light greys `--cpp-tint-1`…`6`, hairlines `rgb(var(--cpp-ink) / a)`. A colour that stays put in both themes because it sits on game art or a coloured fill keeps its literal; `src/themeCss.test.ts` fails on any white, light grey, dark grey or gray-1 text written as a literal unless its declaration carries a `/* fixed: why */` comment.

### Icons

Blueprint's own icon loader is patched out (`patches/`), so an icon renders only if `src/icons.ts` bundles its paths, and at the size it is drawn: Blueprint takes the 20px paths for an icon drawn at 20px or more, which `NonIdealState`, `Alert` (so `showAlert` / `showConfirm`), `Drawer` and `<Icon size={20}>` always are. A missing one renders blank and toasts "missing icon". `pnpm lint` reports it (`cpp/bundled-icon`) wherever the name is written out: icon props, `{ icon: … }` objects, and values typed `IconName`.
