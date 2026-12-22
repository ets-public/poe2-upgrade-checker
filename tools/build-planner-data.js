#!/usr/bin/env node
'use strict';
// Makes src/core/buildplanner-data.json, what the app needs to turn a PoE2 Build Planner file
// (.build) into a Path of Building build. Run it again when the passive tree or Path of Building
// changes (a new league):
//
//   node tools/build-planner-data.js
//
// Everything comes from the bundled Path of Building (vendor/pob, `npm run pob`):
// - passives: a .build names passives by the game's PassiveSkills ids ("strength89"); Path of
//   Building by their tree hash. Since 0.27 its tree.lua has both (stringId and the node's key), so
//   Grinding Gear Games' own tree export isn't needed any more.
// - ascendancies: the game's ascendancy ids ("Sorceress3") and names, with their class
// - gems: every gem the bundled Path of Building knows, by the game's id, with its top level
// - uniques: the bundled Path of Building's unique items as item text, so a guide's unique can be
//   put on the build by name
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const POB = path.join(ROOT, 'vendor', 'pob', 'src');
const OUT = path.join(ROOT, 'src', 'core', 'buildplanner-data.json');

// the tree the bundled Path of Building uses. PoB 1.0 ships TreeData/<version>/tree.lua only
// (no tree.json), so read the Lua: the node hashes it knows, which passives are "+5 to any
// attribute", and its classes.
const versions = fs.readFileSync(path.join(POB, 'GameVersions.lua'), 'utf8');
const treeList = [...versions.match(/treeVersionList\s*=\s*\{([^}]*)\}/)[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
const treeVersion = treeList[treeList.length - 1];
const targetVersion = versions.match(/liveTargetVersion\s*=\s*"([^"]+)"/)[1];
const treeSrc = fs.readFileSync(path.join(POB, 'TreeData', treeVersion, 'tree.lua'), 'utf8');

function luaTable(key) {
  const at = treeSrc.search(new RegExp(`\\r?\\n\\t${key}=\\{`));
  if (at < 0) throw new Error(`no ${key} table in PoB's tree.lua`);
  const start = treeSrc.indexOf('{', at);
  for (let depth = 0, i = start; i < treeSrc.length; i++) {
    if (treeSrc[i] === '{') depth++;
    else if (treeSrc[i] === '}' && !--depth) return treeSrc.slice(start, i + 1);
  }
  throw new Error(`unbalanced ${key} table in PoB's tree.lua`);
}

const passives = {};
// "+5 to any Attribute" passives: a .build doesn't say which attribute was picked
const attributeNodes = [];
for (const m of luaTable('nodes').matchAll(/\r?\n\t\t\[(\d+)\]=\{([\s\S]*?)\r?\n\t\t\},?(?=\r?\n)/g)) {
  const id = (m[2].match(/\n\t\t\tstringId="([^"]+)"/) || [])[1];
  if (id) passives[id] = Number(m[1]);
  if (/isAttribute=true/.test(m[2])) attributeNodes.push(Number(m[1]));
}
if (!Object.keys(passives).length) throw new Error("no stringId on the nodes of PoB's tree.lua");
// classes: PoB's own integer id ("classInternalId", what PassiveSpec reads) by class name, and each
// class's ascendancies, from the class entries of tree.lua
const classes = {};
const ascendancies = {};
for (const m of luaTable('classes').matchAll(/\r?\n\t\t\[\d+\]=\{([\s\S]*?)\r?\n\t\t\}/g)) {
  const name = (m[1].match(/\n\t\t\tname="([^"]+)"/) || [])[1];
  const id = (m[1].match(/\n\t\t\tintegerId=(\d+)/) || [])[1];
  if (!name || id == null) continue;
  classes[name] = Number(id);
  for (const a of m[1].matchAll(/\n\t{5}internalId="([^"]+)",\r?\n\t{5}name="([^"]+)"/g)) ascendancies[a[1]] = { name: a[2], className: name };
}
if (!Object.keys(classes).length) throw new Error("no classes with an integerId in PoB's tree.lua");

// gems: "Metadata/Items/Gems/SkillGemEarthquake" -> { name, max, support }
const gems = {};
const gemSrc = fs.readFileSync(path.join(POB, 'Data', 'Gems.lua'), 'utf8');
for (const block of gemSrc.split(/\n\t\["Metadata\/[^"]+"\] = \{/).slice(1)) {
  const id = (block.match(/\n\t\tgameId = "([^"]+)"/) || [])[1];
  const name = (block.match(/\n\t\tname = "([^"]+)"/) || [])[1];
  if (!id || gems[id]) continue;
  const attr = /\n\t\t\tstrength = true/.test(block) ? 'str' : /\n\t\t\tdexterity = true/.test(block) ? 'dex' : /\n\t\t\tintelligence = true/.test(block) ? 'int' : null;
  gems[id] = { name: name || id.split('/').pop(), max: Number((block.match(/\n\t\tnaturalMaxLevel = (\d+)/) || [])[1]) || 20, support: /\n\t\t\tsupport = true/.test(block), ...(attr ? { attr } : {}) };
}

// uniques: name -> item text from Path of Building's own list (its newest variant, rolls as ranges,
// which Path of Building takes at their middle)
const uniques = {};
const uDir = path.join(POB, 'Data', 'Uniques');
for (const f of fs.readdirSync(uDir).filter((x) => x.endsWith('.lua'))) {
  const text = fs.readFileSync(path.join(uDir, f), 'utf8');
  for (const m of text.matchAll(/\[\[\n?([\s\S]*?)\]\]/g)) {
    const lines = m[1].split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const name = lines[0];
    if (uniques[name]) continue;
    uniques[name] = lines.join('\n');
  }
}

// base types, so a guide's rare can be found among its text ("Rare Gloves\nVaal Gloves\n1. …").
// PoB 1.0 keys them by metadata path and puts the name in `name` ("Sapphire Ring"); older files
// keyed them by the name itself.
const bases = [];
const bDir = path.join(POB, 'Data', 'Bases');
for (const f of fs.readdirSync(bDir).filter((x) => x.endsWith('.lua'))) {
  const txt = fs.readFileSync(path.join(bDir, f), 'utf8');
  for (const m of txt.matchAll(/^itemBases\["([^"]+)"\] = \{([\s\S]*?)^\}/gm)) {
    const named = (m[2].match(/^\tname = "([^"]+)"/m) || [])[1];
    bases.push(named || m[1]);
  }
}

const out = {
  attributeNodes, bases,
  source: `Path of Building 2 data, passive tree ${treeVersion}`,
  treeVersion, targetVersion, classes, ascendancies, passives, gems, uniques,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`${Object.keys(passives).length} passives, ${Object.keys(ascendancies).length} ascendancies, ${Object.keys(gems).length} gems, ${Object.keys(uniques).length} uniques -> ${path.relative(ROOT, OUT)} (${Math.round(fs.statSync(OUT).size / 1024)} KB)`);
