# Route data: sources and licences

The campaign routes in this folder are built from two open-source projects, used under the MIT
licence. Thank you to their authors.

- `poe1.json`: the route and area ids come from **exile-leveling** by HeartofPhos
  (https://github.com/HeartofPhos/exile-leveling), league-start route with all three bandits killed.
  Copyright (c) 2025 HeartofPhos.
- `poe1-gems.json`: which gems each quest gives and each vendor sells, by class, from
  **exile-leveling**'s gem data (same project, commit b7b2dd0), trimmed to the quests and fields the app
  uses. Copyright (c) 2025 HeartofPhos.
- `poe2.json`: the route, area ids, level targets and permanent rewards of Acts 1-4 come from **Splitstone**
  (https://github.com/noman-omen/poe2-splitstone), patch 0.5.5 (Forbidden Rites), with the 1.0 and 1.0.1 changes
  worked in. Copyright (c) 2026 Splitstone contributors. Acts 5 and 6 (new in PoE2 1.0) are written by
  this app from the quests' facts (areas, bosses, rewards); their area ids and levels come from
  **Path of Building 2** (https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2), MIT licence.

The optional PoE2 steps of Acts 1-4 are Splitstone's own notes on optional zones, bosses and side content. The
optional PoE1 side quests (the ones exile-leveling's route leaves out: A Dirty Job, A Swig of Hope, A
Fixture of Fate, The King's Feast, Bestel's Epic, In Memory of Greust, The Wings of Vastiri, Fastis
Fortuna, No Love for Old Ghosts and Map to Tsoatha) are written
by this app from the quests' facts (areas, NPCs, rewards) as listed on poedb.tw.

The "endgame" cards and the reward notes added to the steps are this app's own.

The projects are all under the MIT licence:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
> NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
> OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
> CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
