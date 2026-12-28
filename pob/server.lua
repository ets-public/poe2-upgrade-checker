-- PoE Upgrade Checker <-> Path of Building bridge.
-- Runs Path of Building's own calculations headless and answers JSON requests, one per line:
--   {"id":1,"cmd":"load","xml":"<PathOfBuilding2>…"}        -> summary of the build
--   {"id":2,"cmd":"eval","items":[{"slot":"Gloves","text":"Item Class: …"}]} -> what each item changes
-- Replies are single lines starting with "@@" (PoB's own log output goes to stderr).
-- Started with the PoB "src" folder as the working directory.

-- the standalone luajit sets the command line in `arg`; PoB reads it, and our Windows host doesn't set it
arg = arg or { [0] = "server.lua" }

-- where Path of Building's runtime libraries are (set by the app when it starts us)
local hostDir = os.getenv("POBHOST_DIR")
if hostDir and hostDir ~= "" then
  local sep = package.config:sub(1, 1)
  package.cpath = hostDir .. sep .. "?.dll;" .. hostDir .. sep .. "?.so;" .. package.cpath
end
local luaPath = os.getenv("POB_LUA_PATH")
if luaPath and luaPath ~= "" then package.path = luaPath .. ";" .. package.path end

-- which Path of Building this is: "poe2" (Path of Building 2) or "poe1" (Path of Building Community);
-- set by the app (pobengine.js). The commands are the same for both.
local GAME = os.getenv("POB_GAME") == "poe1" and "poe1" or "poe2"

local out = io.stdout
local function reply(t) out:write("@@", t, "\n"); out:flush() end
-- PoB prints a lot while it loads: keep stdout for replies only
local recent = {}
print = function(...)
  local n = select('#', ...); local p = {}
  for i = 1, n do p[i] = tostring((select(i, ...))) end
  local line = table.concat(p, "\t")
  io.stderr:write(line, "\n")
  recent[#recent + 1] = line
  if #recent > 30 then table.remove(recent, 1) end
end

-- PoB's files start with a "#@" line its own launcher understands; plain LuaJIT doesn't
local rawDofile = dofile
dofile = function(path)
  local f = io.open(path, "rb")
  if not f then return rawDofile(path) end
  local src = f:read("*a"); f:close()
  src = src:gsub("^#[^\n]*", "")
  return assert(loadstring(src, "@" .. path))()
end

-- lua-utf8 is a native module next to lua51.dll; if it won't load, a plain-Lua stand-in keeps
-- PoB working (it only uses it for a few string functions on item and skill names)
if not pcall(require, "lua-utf8") then
  io.stderr:write("lua-utf8 not available, using a plain Lua stand-in\n")
  package.loaded["lua-utf8"] = nil
  package.preload["lua-utf8"] = function()
    local u = {}
    u.find, u.gsub, u.match, u.sub, u.reverse, u.len, u.lower, u.upper, u.format, u.byte, u.char = string.find, string.gsub, string.match, string.sub, string.reverse, string.len, string.lower, string.upper, string.format, string.byte, string.char
    u.next = function(s, i) i = (i or 0) + 1; if i > #s then return nil end; local c = s:byte(i); local n = c >= 240 and 4 or c >= 224 and 3 or c >= 192 and 2 or 1; return i, s:sub(i, i + n - 1) end
    return u
  end
end

-- PoB1 headless: _SimpleGraphic.def.lua stubs Inflate() to return "", which breaks timeless jewel
-- data (Data/TimelessJewelData/*.zip are zlib streams). Give it a real one through LuaJIT's FFI and zlib.
local function installInflate()
  local ok, ffi = pcall(require, "ffi")
  if not ok then return end
  pcall(ffi.cdef, [[
    typedef struct { const unsigned char *next_in; unsigned int avail_in; unsigned long total_in;
      unsigned char *next_out; unsigned int avail_out; unsigned long total_out;
      const char *msg; void *state; void *zalloc; void *zfree; void *opaque;
      int data_type; unsigned long adler; unsigned long reserved; } pob_z_stream;
    const char *zlibVersion(void);
    int inflateInit2_(pob_z_stream *strm, int windowBits, const char *version, int stream_size);
    int inflate(pob_z_stream *strm, int flush);
    int inflateEnd(pob_z_stream *strm);
  ]])
  local z
  for _, name in ipairs({ "z", "libz.so.1", "zlib1", "zlib" }) do
    local okl, lib = pcall(ffi.load, name); if okl then z = lib; break end
  end
  if not z then io.stderr:write("zlib not found: timeless jewels won't work\n"); return end
  local CHUNK = 1048576
  local buf = ffi.new("unsigned char[?]", CHUNK)
  return function(data)
    if not data or #data == 0 then return "" end
    local strm = ffi.new("pob_z_stream")
    if z.inflateInit2_(strm, 15 + 32, z.zlibVersion(), ffi.sizeof(strm)) ~= 0 then return "" end
    strm.next_in = ffi.cast("const unsigned char *", data); strm.avail_in = #data
    local parts, rc = {}, 0
    repeat
      strm.next_out = buf; strm.avail_out = CHUNK
      rc = z.inflate(strm, 0)
      if rc ~= 0 and rc ~= 1 then break end
      parts[#parts + 1] = ffi.string(buf, CHUNK - strm.avail_out)
    until rc == 1
    z.inflateEnd(strm)
    return rc == 1 and table.concat(parts) or ""
  end
end
local realInflate = GAME == "poe1" and installInflate() or nil

-- PoB waits for Enter when it can't start; we're not a console, so don't let it block
local rawRead = io.read
local starting = true
io.read = function(...) if starting then return nil end; return rawRead(...) end
dofile("HeadlessWrapper.lua")
starting = false
io.read = rawRead
if realInflate then Inflate = realInflate end
local dkjson = require("dkjson")
-- PoB's launch object (it holds promptMsg, PoB's error message). PoB2's HeadlessWrapper keeps it in a
-- local, PoB1's in the global __mainObject__; SetMainObject has it as an upvalue in both.
local mainObject = rawget(_G, "mainObject") or rawget(_G, "__mainObject__")
if not mainObject and type(SetMainObject) == "function" then
  for i = 1, 20 do
    local n, v = debug.getupvalue(SetMainObject, i)
    if not n then break end
    if n == "mainObject" then mainObject = v; break end
  end
end
if not build or (mainObject and mainObject.promptMsg) then
  local msg = tostring(mainObject and mainObject.promptMsg or table.concat(recent, "\n"))
  msg = msg:gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", "")
  out:write("@@", dkjson.encode({ ready = false, error = msg }), "\n"); out:flush()
  os.exit(1)
end

-- Path of Building is running now. From here on it only reads builds and items you give it (a pobb.in
-- link, a .build file from a guide): take away what it never needs for that, so a build file can't do
-- more than describe a build, whatever ends up in it. No running programs, no loading native code, no
-- deleting or renaming files, and writing only inside Path of Building's own folder.
do
  local function blocked(name) return function() error(name .. " is turned off in the app's Path of Building", 2) end end
  os.execute, io.popen, os.remove, os.rename, os.tmpname = blocked("os.execute"), blocked("io.popen"), blocked("os.remove"), blocked("os.rename"), blocked("os.tmpname")
  package.loadlib = blocked("package.loadlib")
  package.cpath = ""
  package.loaded.ffi = nil
  package.preload.ffi = blocked("ffi")
  local rawOpen = io.open
  io.open = function(path, mode)
    mode = mode or "r"
    if mode:find("[wa+]") then
      local p = tostring(path)
      if p:find("^[/\\]") or p:find("^%a:") or p:find("%.%.") then return nil, p .. ": writing outside Path of Building's folder is turned off" end
      -- timeless jewel tables are unpacked in memory each time: no unpacked copies (hundreds of MB) on disk
      if p:find("TimelessJewelData", 1, true) then return nil, p .. ": not kept on disk" end
    end
    return rawOpen(path, mode)
  end
end

local function enc(v) return dkjson.encode(v) end

-- the numbers we report, read safely from a PoB output table
local function num(v) v = tonumber(v); if v == nil or v ~= v or v == math.huge or v == -math.huge then return nil end; return v end
local function pick(o)
  if not o then return {} end
  local m = o.Minion or {}
  local r = {
    FullDPS = num(o.FullDPS), CombinedDPS = num(o.CombinedDPS), TotalDPS = num(o.TotalDPS),
    ImpaleChance = num(o.ImpaleChance), ImpaleDPS = num(o.ImpaleDPS),
    MinionDPS = num(m.CombinedDPS) or num(m.TotalDPS), AverageHit = num(o.AverageHit) or num(o.MainHand and o.MainHand.AverageHit), MinionAverageHit = num(m.AverageHit) or num(m.MainHand and m.MainHand.AverageHit), MinionLife = num(m.Life), MinionES = num(m.EnergyShield),
    Life = num(o.Life), EnergyShield = num(o.EnergyShield), Mana = num(o.Mana), Ward = num(o.Ward),
    TotalEHP = num(o.TotalEHP), Armour = num(o.Armour), Evasion = num(o.Evasion),
    Spirit = num(o.Spirit), SpiritUnreserved = num(o.SpiritUnreserved), ManaUnreserved = num(o.ManaUnreserved),
    -- PoE1: reservation instead of Spirit, block and spell suppression
    ManaUnreservedPercent = num(o.ManaUnreservedPercent), LifeUnreserved = num(o.LifeUnreserved), LifeUnreservedPercent = num(o.LifeUnreservedPercent),
    ManaReserved = num(o.ManaReserved), LifeReserved = num(o.LifeReserved),
    BlockChance = num(o.BlockChance), SpellSuppressionChance = num(o.SpellSuppressionChance),
    Str = num(o.Str), Dex = num(o.Dex), Int = num(o.Int),
    ReqStr = num(o.ReqStr), ReqDex = num(o.ReqDex), ReqInt = num(o.ReqInt),
    MovementSpeedMod = num(o.MovementSpeedMod), LifeRegenRecovery = num(o.LifeRegenRecovery),
    EHPSurvivalTime = num(o.EHPSurvivalTime),
  }
  for _, t in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do r[t .. "MaximumHitTaken"] = num(o[t .. "MaximumHitTaken"]) end
  for _, el in ipairs({ "Fire", "Cold", "Lightning", "Chaos" }) do
    r[el .. "Resist"] = num(o[el .. "Resist"])
    r[el .. "ResistTotal"] = num(o[el .. "ResistTotal"])
    r[el .. "ResistOverCap"] = num(o[el .. "ResistOverCap"])
    -- PoB doesn't output the max itself, but it does output how much you're missing
    local res, missing = r[el .. "Resist"], num(o["Missing" .. el .. "Resist"])
    r[el .. "ResistMax"] = (res and missing) and (res + missing) or nil
  end
  return r
end

-- Path of Building's own comparison, line for line: what its item tooltip lists under "Equipping this
-- item in … will give you:" (every changed stat of its side bar, yours and your minions'), made by
-- its own function with a stand-in tooltip that only collects the lines. Each line comes back as
-- { text = "+1,234.5 Hit DPS (+3.2%)", good = true|false, minion = true|nil }.
local function compareLines(base, out)
  if not (base and out and build and build.AddStatComparesToTooltip) then return nil end
  local MARK = "\1"
  local pos = colorCodes and colorCodes.POSITIVE or "^x33FF77"
  local list, minion = {}, false
  local tip = setmetatable({}, { __index = function() return function() end end })
  tip.AddLine = function(_, _, text)
    text = tostring(text or "")
    -- the header line(s): ours, plus PoB's "Minion:" / "Player:" when the main skill is a minion's
    if text:find(MARK, 1, true) or text == "^7Player:" then
      minion = text:find("Minion:", 1, true) ~= nil
      return
    end
    if #list >= 80 then return end
    local good = text:sub(1, #pos) == pos
    local plain = text:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")
    list[#list + 1] = { text = plain, good = good, minion = minion or nil }
  end
  local ok = pcall(build.AddStatComparesToTooltip, build, tip, base, out, MARK)
  if not ok then return nil end
  return list
end

-- PoB releases build items with new("Item", text); its dev branch with new("Item"):Item(text)
-- the bundled Path of Building's version ("2.67.2"), from its launch object or its manifest
local pobVersionCache
local function pobVersion()
  if pobVersionCache ~= nil then return pobVersionCache or nil end
  local o = mainObject or rawget(_G, "launch")
  local v = o and o.versionNumber
  if not v then
    for _, p in ipairs({ "../manifest.xml", "manifest.xml" }) do
      local f = io.open(p, "r")
      if f then v = (f:read("*a") or ""):match('<Version number="([%d%.]+)"'); f:close() end
      if v then break end
    end
  end
  pobVersionCache = v or false
  return v
end

local function makeItem(text)
  local ok, item = pcall(new, "Item", text)
  if ok and item and item.base then return item end
  local ok2, item2 = pcall(function() return new("Item"):Item(text) end)
  if ok2 and item2 and item2.base then return item2 end
  return nil
end

-- a build set to weapon set II keeps its active weapons in PoB's "Weapon 1 Swap"/"Weapon 2 Swap" slots
local function pobSlot(name)
  local set = build.itemsTab.activeItemSet
  if name and name:match("^Weapon [12]$") and set and set.useSecondWeaponSet then return name .. " Swap" end
  return name
end

local SLOTS = { "Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt" }
if GAME == "poe1" then for _, n in ipairs({ "Ring 3", "Flask 1", "Flask 2", "Flask 3", "Flask 4", "Flask 5" }) do SLOTS[#SLOTS + 1] = n end end
local function gearNames()
  local g = {}
  for _, name in ipairs(SLOTS) do
    local slot = build.itemsTab.slots[pobSlot(name)]
    local it = slot and slot.selItemId and build.itemsTab.items[slot.selItemId]
    if it then g[name] = it.title or it.name end
  end
  return g
end

-- Your main skill, kept through a gear change. Path of Building knows the main skill only by its
-- place in the skill list, and it takes a skill an item grants (a sceptre's aura, a weapon's own
-- skill, the default attack) off that list and adds it again at the end whenever that item is put
-- on anew. So after any real gear change the same number can point at another skill: the build was
-- then judged on, say, an aura, with no damage at all. skillState() notes which skill is the main
-- one and each granted skill's settings; restoreSkills() points Path of Building back at it and puts
-- the settings back on the skills it added again.
local function groupKey(g)
  local gem = g.gemList and g.gemList[1]
  return tostring(g.slot or "") .. "|" .. tostring(gem and (gem.skillId or gem.nameSpec) or "")
end
local function skillState()
  local list = build.skillsTab.socketGroupList or {}
  local st = { main = list[build.mainSocketGroup], seen = {}, byKey = {} }
  for _, g in ipairs(list) do
    st.seen[g] = true
    if g.source or g.ucDefault then
      st.byKey[groupKey(g)] = { enabled = g.enabled, full = g.includeInFullDPS, skill = g.mainActiveSkill, skillCalcs = g.mainActiveSkillCalcs }
    end
  end
  if st.main and (st.main.source or st.main.ucDefault) then st.mainKey = groupKey(st.main) end
  return st
end
local function restoreSkills(st)
  if not st then return false end
  local list = build.skillsTab.socketGroupList or {}
  local changed, want = false, nil
  for i, g in ipairs(list) do
    if g == st.main then want = i end
    if not st.seen[g] and (g.source or g.ucDefault) then
      local old = st.byKey[groupKey(g)]
      if old then
        if old.enabled ~= nil and g.enabled ~= old.enabled then g.enabled = old.enabled; changed = true end
        if (g.includeInFullDPS or false) ~= (old.full or false) then g.includeInFullDPS = old.full; changed = true end
        if old.skill and g.mainActiveSkill ~= old.skill then g.mainActiveSkill = old.skill; changed = true end
        if old.skillCalcs and g.mainActiveSkillCalcs ~= old.skillCalcs then g.mainActiveSkillCalcs = old.skillCalcs end
      end
    end
  end
  -- the main skill itself was added again (its item was put on anew): the same skill in the same slot
  if not want and st.mainKey then
    for i, g in ipairs(list) do if (g.source or g.ucDefault) and groupKey(g) == st.mainKey then want = i; break end end
  end
  if want and want ~= build.mainSocketGroup then build.mainSocketGroup = want; changed = true end
  if changed then build.buildFlag = true; runCallback("OnFrame") end
  return changed
end

-- put items you copied in game into PoB's build, so it calculates with what you really wear
local function equip(list)
  local done = {}
  for _, e in ipairs(list or {}) do
    local slot = build.itemsTab.slots[pobSlot(e.slot)]
    if e.clear and slot then
      slot:SetSelItemId(0)
      done[#done + 1] = e.slot
    else
      local item = e.text and makeItem(e.text)
      if item and slot then
        build.itemsTab:AddItem(item, true)
        slot:SetSelItemId(item.id)
        done[#done + 1] = e.slot
      end
    end
  end
  build.itemsTab:PopulateSlots()
  build.buildFlag = true
  runCallback("OnFrame")
  return done
end

-- your allocated jewel sockets on the passive tree, in PoB's order ("Socket #1"…), with what's in them
local function jewelSockets()
  local list = {}
  local it = build.itemsTab
  -- PoB refreshes activeSocketList only while drawing, so read the allocated sockets ourselves
  local ids = {}
  for nodeId in pairs(it.sockets or {}) do if build.spec.allocNodes[nodeId] then ids[#ids + 1] = nodeId end end
  table.sort(ids)
  for n, nodeId in ipairs(ids) do
    local sock = it.sockets[nodeId]
    sock.inactive = false
    if sock then
      local node = build.spec.nodes[nodeId]
      -- sockets made by cluster-style jewels (containJewelSocket) aren't on the main tree
      if not (node and node.containJewelSocket) then
        local jewel = sock.selItemId and sock.selItemId ~= 0 and it.items[sock.selItemId] or nil
        list[#list + 1] = { slot = sock.slotName, nodeId = nodeId, label = "Socket #" .. n, jewel = jewel and (jewel.title or jewel.name) or nil,
          -- PoE1: swapping out a cluster jewel keeps its passives allocated in PoB's quick calculation,
          -- so a result there overstates; the app doesn't trust it
          cluster = (jewel and jewel.clusterJewel) and true or nil }
      end
    end
  end
  -- PoE1: abyssal sockets on your gear ("Belt Abyssal Socket 1"…), for items that have them
  for _, name in ipairs(SLOTS) do
    local parent = it.slots[pobSlot(name)]
    local item = parent and parent.selItemId and it.items[parent.selItemId]
    for i = 1, (item and item.abyssalSocketCount or 0) do
      local s = parent.abyssalSocketList and parent.abyssalSocketList[i]
      if s then
        local jewel = s.selItemId and s.selItemId ~= 0 and it.items[s.selItemId] or nil
        list[#list + 1] = { slot = s.slotName, label = name .. " Abyssal #" .. i, abyssal = true, jewel = jewel and (jewel.title or jewel.name) or nil }
      end
    end
  end
  return list
end

-- PoE1: how many gems your biggest socket group in each gear slot uses, so an item with fewer
-- links can be flagged (PoB's quick calculation keeps your gems linked whatever the new item has)
local function slotGems()
  if GAME ~= "poe1" then return nil end
  local r = {}
  for _, g in ipairs(build.skillsTab.socketGroupList or {}) do
    -- weapon swap: only the weapon set the build is using counts
    local swap = tostring(g.slot or ""):match(" Swap$") ~= nil
    local set = build.itemsTab.activeItemSet
    local second = set and set.useSecondWeaponSet
    if g.slot and g.enabled ~= false and not g.source and (not tostring(g.slot):match("^Weapon") or swap == (second and true or false)) then
      local n = 0
      local col = { R = 0, G = 0, B = 0, W = 0 }
      local names = { "R", "G", "B" }
      for _, gem in ipairs(g.gemList or {}) do
        local ge = gem.grantedEffect or (gem.gemData and gem.gemData.grantedEffect)
        if gem.enabled ~= false and (gem.gemData or gem.grantedEffect) then
          n = n + 1
          local c = ge and ge.color and names[ge.color] or "W"
          col[c] = col[c] + 1
        end
      end
      local slot = tostring(g.slot):gsub(" Swap$", "")
      if n > 0 and (not r[slot] or n > r[slot].gems) then r[slot] = { gems = n, label = g.displayLabel or g.label, colours = col } end
    end
  end
  return r
end

-- What kind of weapon/offhand each weapon slot holds ("Two Handed Axe", "One Handed Sword" +
-- "Thrusting", "Staff" + "Warstaff"), so imported items get their real item class (the export doesn't
-- say, and a base's name often doesn't either: a Smithing Hammer is a one-hand mace)
local function gearTypes()
  local r = {}
  for _, name in ipairs({ "Weapon 1", "Weapon 2", "Weapon 1 Swap", "Weapon 2 Swap" }) do
    local slot = build.itemsTab.slots[name]
    local it = slot and slot.selItemId and build.itemsTab.items[slot.selItemId]
    if it and it.base then r[name] = { type = it.base.type, subType = it.base.subType, name = it.title or it.name } end
  end
  return r
end

-- what the main skill is: attack or spell, melee or projectile, minions (for the gear score profile)
local function skillKind()
  local ms = build.calcsTab.mainEnv.player.mainSkill
  local t = (ms and ms.skillTypes) or {}
  return { attack = not not t[SkillType.Attack], spell = not not t[SkillType.Spell], melee = not not t[SkillType.Melee],
    projectile = not not (t[SkillType.Projectile] or t[SkillType.RangedAttack]), minion = not not (ms and ms.minion) }
end

-- the main skill's name: the group's label, or its picked active skill when the group has several
-- ("Load Fragmentation Rounds" in the Fragmentation Rounds group)
local function mainSkillName(g)
  if not g then return nil end
  local list = g.displaySkillList or {}
  local s = #list > 1 and list[g.mainActiveSkill or 1]
  local e = s and s.activeEffect
  local n = e and ((e.grantedEffect and e.grantedEffect.name) or (e.srcInstance and e.srcInstance.nameSpec))
  return n or g.displayLabel or nil
end

local function summary()
  local o = build.calcsTab.mainOutput
  local okk, kind = pcall(skillKind)
  local okt, types = pcall(gearTypes)
  local skill = build.mainSocketGroup and build.skillsTab.socketGroupList[build.mainSocketGroup]
  local okg, gems = pcall(slotGems)
  return {
    slotGems = okg and gems or nil, gearTypes = okt and types or nil, kind = okk and kind or nil,
    ok = true, game = GAME, treeVersion = build.spec and build.spec.treeVersion,
    className = build.spec and build.spec.curClassName, ascendancy = build.spec and build.spec.curAscendClassName,
    level = build.characterLevel,
    mainSkill = mainSkillName(skill),
    stats = pick(o),
    gear = gearNames(),
    sockets = jewelSockets(),
  }
end

-- PoE2: Path of Building 0.27 moved the campaign's permanent rewards (Spirit, resistances, life)
-- from its Configuration tab, where they were on by default, to nodes on the passive tree. A build
-- saved before that has none of those nodes, so it would be judged as if the campaign was never
-- played. Give such a build the rewards its level has reached: the fixed ones unless the build
-- turned them off, and the "pick one" ones it had picked. key = the old Configuration setting.
local CAMPAIGN = {
  { level = 2, key = "questAct 1ClearfellBeira", stat = "+10% to Cold Resistance" },
  { level = 11, key = "questAct 1FreythornKing In The Mists", stat = "+30 to Spirit" },
  { level = 15, key = "questAct 1Ogham ManorCandlemass", stat = "+20 to maximum Life" },
  { level = 26, key = "questAct 2Valley of the TitansMedallion", pick = true },
  { level = 30, key = "questAct 2Spires of DesharSisters of Garukhan Shrine", stat = "+10% to Lightning Resistance" },
  { level = 35, key = "questAct 3Venom CryptsVenom Draught", pick = true },
  { level = 36, key = "questAct 3Azak BogIgnagduk", stat = "+30 to Spirit" },
  { level = 37, key = "questAct 3Jiquani's MachinariumBlackjaw", stat = "+10% to Fire Resistance" },
  { level = 51, key = "questAct 4Eye of HinekoraSilent Hall", stat = "5% increased Maximum Mana" },
  { level = 51, key = "questAct 4Eye of HinekoraTribal Medicine", pick = true },
  { level = 51, key = "questAct 4Abandoned PrisonGoddess of Justice", pick = true },
  { level = 52, key = "questAct 4Halls Of The DeadTawhoa's Test", pick = true },
  { level = 52, key = "questAct 4Halls Of The DeadTasalio's Test", pick = true },
  { level = 52, key = "questAct 4Halls Of The DeadNgamahu's Test", pick = true },
  -- the 0.5 Interludes' rewards: PoE2 1.0 gives the same two in Act 5
  { level = 55, key = "questInterlude 2Khari CrossingMolten Shrine", stat = "5% increased maximum Life" },
  { level = 58, key = "questInterlude 3Kriar VillageLythara", stat = "+40 to Spirit" },
}
local function addCampaignRewards()
  if GAME ~= "poe2" then return nil end
  for _, node in pairs(build.spec.allocNodes) do if node.isQuestReward then return nil end end
  local cfg = build.configTab
  local set = cfg.configSets and cfg.configSets[cfg.activeConfigSetId]
  if not (set and set.customModsList) then return nil end
  local level, lines = tonumber(build.characterLevel) or 1, {}
  for _, q in ipairs(CAMPAIGN) do
    local had = cfg.input[q.key]
    if level >= q.level and had ~= false then
      local text = q.stat or (type(had) == "string" and had ~= "None" and had) or nil
      for line in (text or ""):gmatch("[^\r\n]+") do lines[#lines + 1] = (line:gsub("^%s+", "")) end
    end
  end
  if #lines == 0 then return nil end
  table.insert(set.customModsList, { title = "Campaign rewards", enabled = true, text = table.concat(lines, "\n") })
  cfg:BuildModList()
  build.buildFlag = true
  runCallback("OnFrame")
  return lines
end

-- Everything worth showing on a character sheet: the PoB numbers (yours and your minions'),
-- skills with their gems, keystones and ascendancy notables. Each part is read on its own, so one
-- PoB version difference can't break the whole sheet.
local function grab(o, keys)
  local r = {}
  if not o then return r end
  for _, k in ipairs(keys) do
    local v = o[k]
    -- dual wielding: PoB keeps some per-hit numbers on the main hand only
    if v == nil and o.MainHand and (k == "AverageHit" or k == "CritChance" or k == "CritMultiplier" or k == "HitChance" or k == "Accuracy") then v = o.MainHand[k] end
    if type(v) == "boolean" then r[k] = v else r[k] = num(v) end
  end
  return r
end
local PLAYER_KEYS = {
  "FullDPS", "TotalDPS", "CombinedDPS", "TotalDotDPS", "AverageHit", "Speed", "CritChance", "CritMultiplier", "HitChance", "Accuracy",
  "Life", "LifeUnreserved", "LifeRegenRecovery", "EnergyShield", "EnergyShieldRecharge", "EnergyShieldRechargeDelay", "EnergyShieldRegenRecovery",
  "Mana", "ManaUnreserved", "ManaRegenRecovery", "Ward", "WardRechargeDelay",
  "Spirit", "SpiritReserved", "SpiritUnreserved",
  "LifeUnreservedPercent", "ManaUnreservedPercent", "LifeReserved", "ManaReserved", "SpellSuppressionChance", "EffectiveSpellSuppressionChance",
  "TotalEHP", "EHPSurvivalTime", "Armour", "Evasion", "EvadeChance", "PhysicalDamageReduction",
  "BlockChance", "BlockChanceMax", "SpellBlockChance", "DeflectChance", "DeflectionRating", "StunAvoidChance", "StunThreshold", "AilmentThreshold",
  "PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
  "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt",
  "MovementSpeedMod", "EffectiveMovementSpeedMod",
  "PowerCharges", "PowerChargesMax", "FrenzyCharges", "FrenzyChargesMax", "EnduranceCharges", "EnduranceChargesMax",
  "ChaosInoculation", "TotalCompanionLife", "PresenceRadiusMetres",
}
local MINION_KEYS = {
  "CombinedDPS", "TotalDPS", "AverageHit", "Speed", "CastRate", "CritChance", "CritMultiplier", "HitChance", "Cooldown",
  "Life", "EnergyShield", "Armour", "Evasion", "TotalEHP", "PhysicalDamageReduction", "BlockChance",
  "FireResist", "ColdResist", "LightningResist", "ChaosResist", "AreaOfEffectRadiusMetres",
}
-- PoE2: the weapon's default attack (Crossbow Shot, Mace Strike, Bow Shot...). The game always gives
-- you one, but this Path of Building version doesn't add it by itself (newer ones do, as "Default
-- Attack" groups: then nothing is added here). It's added as a skill group of its own, for the main
-- weapon set, at the level your character level allows, after loading and after gear changes.
-- Which skill goes with which weapons is the game's (Path of Building 2's CharacterMeleeSkills data);
-- a weapon whose default skill this PoB version doesn't know gets none.
local DEFAULT_ATTACK = {
  ["Bow|Unarmed"] = { "Bow" }, ["Crossbow|Unarmed"] = { "Crossbow" }, ["Warstaff|Unarmed"] = { "Quarterstaff" },
  ["Spear|Unarmed"] = { "Spear", "SpearThrow" }, ["Spear|Buckler"] = { "SpearOffHand", "SpearThrow" },
  ["One Hand Mace|Unarmed"] = { "1HMace" }, ["One Hand Mace|One Hand Mace"] = { "MaceMace" }, ["One Hand Mace|Two Hand Mace"] = { "MaceMace" },
  ["Two Hand Mace|Unarmed"] = { "2HMace" }, ["Two Hand Mace|One Hand Mace"] = { "MaceMace" }, ["Two Hand Mace|Two Hand Mace"] = { "MaceMace" },
  ["Unarmed|One Hand Mace"] = { "1HMace" }, ["Unarmed|Two Hand Mace"] = { "1HMace" },
  ["One Hand Sword|Unarmed"] = { "1HSword" }, ["One Hand Sword|One Hand Sword"] = { "SwordSword" }, ["One Hand Sword|Two Hand Sword"] = { "SwordSword" },
  ["Two Hand Sword|Unarmed"] = { "2HSword" }, ["Two Hand Sword|One Hand Sword"] = { "SwordSword" }, ["Two Hand Sword|Two Hand Sword"] = { "SwordSword" },
  ["One Hand Axe|Unarmed"] = { "1HAxe" }, ["One Hand Axe|One Hand Axe"] = { "AxeAxe" }, ["One Hand Axe|Two Hand Axe"] = { "AxeAxe" },
  ["Two Hand Axe|Unarmed"] = { "2HAxe" }, ["Two Hand Axe|One Hand Axe"] = { "AxeAxe" }, ["Two Hand Axe|Two Hand Axe"] = { "AxeAxe" },
  ["Claw|Unarmed"] = { "Claw" }, ["Claw|Claw"] = { "ClawClaw" }, ["Unarmed|Claw"] = { "Claw" },
  ["Dagger|Unarmed"] = { "Dagger" }, ["Dagger|Dagger"] = { "DaggerDagger" }, ["Unarmed|Dagger"] = { "Dagger" },
  ["Flail|Unarmed"] = { "Flail" }, ["Talisman|Unarmed"] = { "Unarmed" }, ["Unarmed|Unarmed"] = { "Unarmed" },
}
local function weaponClass(item)
  local b = item and item.base
  if not b then return "Unarmed" end
  if b.tags and b.tags.buckler then return "Buckler" end
  if b.subType == "Warstaff" then return "Warstaff" end
  if b.weapon then return b.type end
  return "Unarmed"
end
local function addDefaultAttack()
  if GAME ~= "poe2" or not build then return end
  local list = build.skillsTab.socketGroupList
  local i = 1
  while list[i] do if list[i].ucDefault then table.remove(list, i) else i = i + 1 end end
  for _, g in ipairs(list) do if g.source == "Default Attack" then return end end
  local function itemIn(name) local s = build.itemsTab.slots[name]; return s and s.selItemId and build.itemsTab.items[s.selItemId] end
  local names = DEFAULT_ATTACK[weaponClass(itemIn("Weapon 1")) .. "|" .. weaponClass(itemIn("Weapon 2"))] or {}
  local added = false
  for _, n in ipairs(names) do
    local gd = build.data.gems["Metadata/Items/Gems/SkillGemPlayerDefault" .. n]
    local ge = gd and gd.grantedEffect
    if ge and ge.levels then
      local lvl = 1
      for l = (gd.naturalMaxLevel or #ge.levels), 1, -1 do
        local ld = ge.levels[l]
        if ld and (ld.levelRequirement or 0) <= (build.characterLevel or 1) then lvl = l; break end
      end
      local g = { label = "", enabled = true, ucDefault = true, includeInFullDPS = false, mainActiveSkill = 1, mainActiveSkillCalcs = 1,
        gemList = { { nameSpec = gd.name, gemId = gd.id, skillId = gd.grantedEffectId, level = lvl, quality = 0, enabled = true, enableGlobal1 = true, enableGlobal2 = false, count = 1, statSet = { index = 1 }, statSetCalcs = { index = 1 } } } }
      build.skillsTab:ProcessSocketGroup(g)
      table.insert(list, g)
      added = true
    end
  end
  if added then build.buildFlag = true; runCallback("OnFrame") end
end

-- The skills you can make the main one: each active skill of each enabled skill group, the weapons'
-- default attacks too (Path of Building adds those as groups of their own). The main one is marked.
local function skillName(s)
  local e = s and s.activeEffect
  return e and ((e.grantedEffect and e.grantedEffect.name) or (e.srcInstance and e.srcInstance.nameSpec)) or nil
end
local function skillChoices(withDps)
  local out = {}
  for i, g in ipairs(build.skillsTab.socketGroupList or {}) do
    if g.enabled ~= false then
      for k, s in ipairs(g.displaySkillList or {}) do
        local name = skillName(s)
        if name and name ~= "" then
          out[#out + 1] = { group = i, skill = k, name = name, default = (g.source == "Default Attack" or g.ucDefault) or nil,
            item = (g.sourceItem and (g.sourceItem.title or g.sourceItem.name)) or nil, slot = g.slot,
            main = (i == build.mainSocketGroup and k == (g.mainActiveSkill or 1)) or nil, full = g.includeInFullDPS and true or nil }
        end
      end
    end
  end
  -- each one's damage as the main skill (what Path of Building shows when you pick it); the main
  -- skill is put back afterwards
  if withDps then
    local list = build.skillsTab.socketGroupList
    local was, wasSkill = build.mainSocketGroup, {}
    for i, g in ipairs(list) do wasSkill[i] = g.mainActiveSkill end
    local function recalc() build.buildFlag = true; runCallback("OnFrame") end
    for _, c in ipairs(out) do
      build.mainSocketGroup = c.group
      list[c.group].mainActiveSkill = c.skill
      if pcall(recalc) then
        local o = build.calcsTab.mainOutput or {}
        local own = num(o.CombinedDPS) or num(o.TotalDPS) or 0
        local minion = num(o.Minion and (o.Minion.CombinedDPS or o.Minion.TotalDPS)) or 0
        c.dps = math.max(own, minion); c.minion = (minion > own) or nil
      end
    end
    build.mainSocketGroup = was
    for i, g in ipairs(list) do g.mainActiveSkill = wasSkill[i] end
    pcall(recalc)
  end
  return out
end
-- Make a skill the main one, by name (and its weapon slot when two have the same name, e.g. the
-- default attack of each weapon set). Path of Building's "Include in Full DPS" ticks are taken off
-- in this loaded copy, so damage is judged with that skill. pick: { name, slot } -> found
local function setMain(pick)
  if type(pick) ~= "table" or not pick.name then return false end
  local list = skillChoices()
  local hit
  for _, c in ipairs(list) do if c.name == pick.name and (not pick.slot or c.slot == pick.slot) then hit = c; break end end
  if not hit then for _, c in ipairs(list) do if c.name == pick.name then hit = c; break end end end
  if not hit then return false end
  for _, g in ipairs(build.skillsTab.socketGroupList or {}) do g.includeInFullDPS = false end
  build.mainSocketGroup = hit.group
  build.skillsTab.socketGroupList[hit.group].mainActiveSkill = hit.skill
  build.buildFlag = true; runCallback("OnFrame")
  return true
end

local function sheet()
  local o = build.calcsTab.mainOutput or {}
  local r = summary()
  r.player = grab(o, PLAYER_KEYS)
  r.res = {}
  for _, el in ipairs({ "Fire", "Cold", "Lightning", "Chaos" }) do
    local v, missing = num(o[el .. "Resist"]), num(o["Missing" .. el .. "Resist"])
    r.res[#r.res + 1] = { el = el, value = v, total = num(o[el .. "ResistTotal"]), over = num(o[el .. "ResistOverCap"]), max = (v and missing) and (v + missing) or nil }
  end
  if o.Minion then
    r.minion = grab(o.Minion, MINION_KEYS)
    pcall(function()
      local ms = build.calcsTab.mainEnv.player.mainSkill
      r.minion.name = ms and ms.minion and ms.minion.minionData and ms.minion.minionData.name or nil
    end)
  end
  -- skills: every socket group with its gems (the main one marked)
  pcall(function()
    r.skills = {}
    for i, g in ipairs(build.skillsTab.socketGroupList or {}) do
      local gems = {}
      for _, gem in ipairs(g.gemList or {}) do
        local name = gem.nameSpec or (gem.grantedEffect and gem.grantedEffect.name)
        if name and name ~= "" then gems[#gems + 1] = { name = name, level = num(gem.level), quality = num(gem.quality), enabled = gem.enabled ~= false, support = not not ((gem.grantedEffect and gem.grantedEffect.support) or (gem.gemData and gem.gemData.grantedEffect and gem.gemData.grantedEffect.support) or (gem.gemData and gem.gemData.tags and gem.gemData.tags.support)) } end
      end
      if #gems > 0 then
        r.skills[#r.skills + 1] = { label = g.displayLabel or g.label, enabled = g.enabled ~= false, main = (i == build.mainSocketGroup), slot = g.slot, gems = gems, default = (g.ucDefault or g.source == "Default Attack") or nil }
      end
    end
  end)
  -- passive tree: keystones, ascendancy notables, notables and points used
  pcall(function()
    local key, asc, notables, points = {}, {}, {}, 0
    for _, node in pairs(build.spec.allocNodes or {}) do
      local t = node.type
      if t ~= "ClassStart" and t ~= "AscendClassStart" then
        if node.ascendancyName then
          if t == "Notable" or node.isNotable then asc[#asc + 1] = node.dn end
        else
          points = points + 1
          if t == "Keystone" then key[#key + 1] = node.dn
          elseif t == "Notable" then notables[#notables + 1] = node.dn end
        end
      end
    end
    local function uniq(t) table.sort(t); local o, last = {}, nil; for _, v in ipairs(t) do if v ~= last then o[#o + 1] = v end; last = v end; return o end
    key, asc, notables = uniq(key), uniq(asc), uniq(notables)
    r.tree = { keystones = key, ascendancy = asc, notables = notables, points = points }
  end)
  return r
end

-- Would wielding the two-hander `item` empty your offhand `offItem`? Asked of Path of Building's own
-- rule for what the offhand can hold with a given weapon (a bow its quiver, a staff a focus with
-- Instruments of Power, Giant's Blood and so on). Its calculation means to drop the offhand for
-- two-handers itself, but in PoE2 that check looks at the offhand before it has read it, so it only
-- ever happened for two-hand swords, axes and maces. One-handers are left alone.
local function offhandDropped(item, offItem)
  if not (item and item.base and offItem and offItem.base) then return false end
  local info = data.weaponTypeInfo[item.base.type]
  if not info or info.oneHand then return false end
  local items = build.itemsTab.items
  local tmp = -7331
  items[tmp] = item
  local set = { ["Weapon 1"] = { selItemId = tmp }, ["Weapon 1 Swap"] = { selItemId = tmp } }
  local ok, fits = pcall(build.itemsTab.IsItemValidForSlot, build.itemsTab, offItem, "Weapon 2", set, build.itemsTab.lastWeaponFlagState)
  items[tmp] = nil
  return ok and not fits
end

local function evalItems(items)
  local calcFunc, base = build.calcsTab:GetMiscCalculator()
  local res = {}
  for i, it in ipairs(items) do
    local ok, r = pcall(function()
      local item = makeItem(it.text)
      if not item then return { ok = false, error = "Path of Building couldn't read this item" .. (pobVersion() and (" (it may be newer than the Path of Building " .. pobVersion() .. " in this app)") or "") } end
      local slot = it.slot
      if slot == "Jewel" then
        -- try it in every allocated socket: replacing the jewel there, or in an empty one
        local multi = {}
        for _, s in ipairs(jewelSockets()) do
          if build.itemsTab:IsItemValidForSlot(item, s.slot) then
            local new_ = calcFunc({ repSlotName = s.slot, repItem = item })
            multi[#multi + 1] = { slot = s.slot, label = s.label, replacing = s.jewel, replacingCluster = s.cluster, abyssal = s.abyssal, after = pick(new_), lines = compareLines(base, new_) }
          end
        end
        if #multi == 0 then return { ok = false, error = "You have no allocated jewel socket this jewel fits" } end
        return { ok = true, slot = slot, before = pick(base), multi = multi }
      end
      if slot == "Flask" and GAME == "poe1" then
        -- a flask or tincture: tried in each of your five flask slots. PoB only counts a flask whose
        -- slot is switched on ("active"), so each slot is switched on for the check, before and after
        -- alike, then put back as it was.
        local multi = {}
        local nf = function(it_) local d = it_ and it_.flaskData; if not d then return nil end
          return { life = num(d.lifeTotal), mana = num(d.manaTotal), duration = num(d.duration), charges = num(d.chargesMax), used = num(d.chargesUsed), effect = num(d.effectInc) } end
        for n = 1, 5 do
          local s = build.itemsTab.slots["Flask " .. n]
          if s and build.itemsTab:IsItemValidForSlot(item, s.slotName) then
            local cur = s.selItemId and build.itemsTab.items[s.selItemId]
            local was = s.active
            s.active = true
            local okb, b = pcall(calcFunc, {})
            local oka, a = pcall(calcFunc, { repSlotName = s.slotName, repItem = item })
            s.active = was
            if okb and oka then
              multi[#multi + 1] = { slot = s.slotName, label = s.slotName, replacing = cur and (cur.title or cur.name) or nil,
                replacingBase = cur and cur.baseName or nil, replacingType = cur and cur.base and cur.base.type or nil,
                replacingSub = cur and cur.base and cur.base.subType or nil, active = was and true or false,
                before = pick(b), after = pick(a), replacingFlask = nf(cur), lines = compareLines(b, a) }
            end
          end
        end
        if #multi == 0 then return { ok = false, error = "Path of Building has no flask slot this fits" } end
        return { ok = true, slot = slot, before = pick(base), multi = multi, flask = nf(item),
          base = item.baseName, type = item.base and item.base.type, sub = item.base and item.base.subType }
      end
      local pslot = pobSlot(slot)
      -- a two-hander takes the place of your offhand too: it's emptied for the calculation
      local off, offId
      if pslot:match("^Weapon 1") then
        off = build.itemsTab.slots[pslot:gsub("^Weapon 1", "Weapon 2")]
        local offItem = off and off.selItemId and build.itemsTab.items[off.selItemId]
        if offItem and offhandDropped(item, offItem) then offId = off.selItemId; off.selItemId = 0 else off = nil end
      elseif pslot:match("^Weapon 2") then
        -- an offhand you couldn't hold with the two-hander you wield
        local main = build.itemsTab.slots[pslot:gsub("^Weapon 2", "Weapon 1")]
        local mainItem = main and main.selItemId and build.itemsTab.items[main.selItemId]
        if mainItem and offhandDropped(mainItem, item) then
          return { ok = false, twoHanded = true, error = "You can't use this with your two-handed weapon (" .. (mainItem.title or mainItem.name or mainItem.baseName or "your weapon") .. ")" }
        end
      end
      local okc, new_ = pcall(calcFunc, { repSlotName = pslot, repItem = item })
      if off then off.selItemId = offId end
      if not okc then error(new_) end
      return { ok = true, slot = slot, before = pick(base), after = pick(new_), lines = compareLines(base, new_) }
    end)
    res[i] = ok and r or { ok = false, error = tostring(r) }
  end
  return res
end

-- Two items at once ("a ring and boots that cap your resistances together"): each first item is
-- put on for real, every second item is tried with it, then your gear goes back as it was.
--   pairs: { { a = {slot, text}, bs = { {slot, text}, ... } }, ... } -> { { before, results = { after|error } } }
local function evalPairs(list) -- (not "pairs": that would hide Lua's own pairs() in here)
  local _, base0 = build.calcsTab:GetMiscCalculator()
  local before = pick(base0)
  local out = {}
  for i, p in ipairs(list or {}) do
    local res = { results = {} }
    local ok, err = pcall(function()
      local slotA = build.itemsTab.slots[pobSlot(p.a.slot)]
      local itemA = makeItem(p.a.text)
      if not (slotA and itemA) then error("Path of Building couldn't read the first item") end
      -- every slot as it is now: putting a two-hander on empties your offhand for real
      -- (PopulateSlots), so all of them go back afterwards, not just this one
      local saved = {}
      for name, s in pairs(build.itemsTab.slots) do if not s.nodeId then saved[name] = s.selItemId or 0 end end
      local st = skillState()
      build.itemsTab:AddItem(itemA, true)
      slotA:SetSelItemId(itemA.id)
      build.itemsTab:PopulateSlots(); build.buildFlag = true; runCallback("OnFrame")
      pcall(restoreSkills, st)
      local okc, e2 = pcall(function()
        local calcFunc = build.calcsTab:GetMiscCalculator()
        for k, b in ipairs(p.bs or {}) do
          local itemB = makeItem(b.text)
          if itemB then
            local okb, new_ = pcall(calcFunc, { repSlotName = pobSlot(b.slot), repItem = itemB })
            res.results[k] = okb and { ok = true, after = pick(new_) } or { ok = false, error = tostring(new_) }
          else res.results[k] = { ok = false, error = "Path of Building couldn't read this item" } end
        end
      end)
      -- your gear back as it was, whatever happened (main hand first, so the offhand fits again)
      for _, name in ipairs({ "Weapon 1", "Weapon 1 Swap" }) do local s = build.itemsTab.slots[name]; if s and saved[name] then s:SetSelItemId(saved[name]) end end
      for name, id in pairs(saved) do local s = build.itemsTab.slots[name]; if s and s.selItemId ~= id then s:SetSelItemId(id) end end
      if build.itemsTab.DeleteItem then pcall(build.itemsTab.DeleteItem, build.itemsTab, itemA) end
      build.itemsTab:PopulateSlots(); build.buildFlag = true; runCallback("OnFrame")
      pcall(restoreSkills, st)
      if not okc then error(e2) end
    end)
    if not ok then res.error = tostring(err) end
    res.ok = ok
    res.before = before
    out[i] = res
  end
  return out
end

-- What a map's or waystone's mods do to you. Mods that act on the player ("Players have -10% to all
-- maximum Resistances") are read by PoB's own mod parser and added for the calculation, one at a
-- time and then all together; the rest are only reported as not calculated. Also: what your main
-- skill's damage is made of and whether it leeches, for the app's own checks (reflect, no leech).
local function variants(text)
  -- a tablet's wording ("Players in your Maps have …", "… in Map"): read as the waystone's
  local t = tostring(text or ""):gsub("%s+$", ""):gsub(" in your Maps", ""):gsub(" in affected Maps", ""):gsub(" in Maps?%f[%W]", ""):gsub(" in Area%f[%W]", "")
  local out = { t }
  local rest = t:match("^[Pp]layers have (.+)$")
  if rest then out[#out + 1] = rest end
  rest = t:match("^[Pp]layers are (.+)$")
  if rest then out[#out + 1] = "You are " .. rest; out[#out + 1] = rest end
  rest = t:match("^[Pp]layers (.+)$")
  if rest then out[#out + 1] = rest end
  rest = t:match("^[Pp]layer (.+)$")
  if rest then out[#out + 1] = rest end
  return out
end
local function parsePlayerMod(text)
  if not tostring(text or ""):match("^[Pp]layer") then return nil end
  for _, v in ipairs(variants(text)) do
    local ok, mods, extra = pcall(modLib.parseMod, v)
    if ok and mods and #mods > 0 and not extra then return mods, v end
  end
  return nil
end
-- PoB's calculator reads the Configuration's mods each time it runs: add the map's for one run.
-- Player mods go on you; monster mods on the enemy (enemy = { mods = {{name,type,value}}, pen = { Fire = 10 } }),
-- penetration through the Configuration's enemy pen boxes, as Path of Building's own map settings do.
local function withMods(modsList, enemyList)
  local cfg = build.configTab
  local saved, savedEnemy = cfg.modList, cfg.enemyModList
  local savedPen = {}
  -- the map's mods only for this one calculation: whatever goes wrong, your config goes back after
  local ok, out = pcall(function()
    local ml = new("ModList")
    ml:AddList(saved)
    for _, mods in ipairs(modsList or {}) do for _, m in ipairs(mods) do ml:AddMod(modLib.setSource(m, "Map")) end end
    cfg.modList = ml
    if enemyList and #enemyList > 0 and savedEnemy then
      local el = new("ModList")
      el:AddList(savedEnemy)
      local pen = {}
      for _, e in ipairs(enemyList) do
        for _, m in ipairs(e.mods or {}) do
          if m.name and m.type and tonumber(m.value) then el:NewMod(m.name, m.type, tonumber(m.value), "Map") end
        end
        for t, v in pairs(e.pen or {}) do pen[t] = (pen[t] or 0) + (tonumber(v) or 0) end
      end
      cfg.enemyModList = el
      for t, v in pairs(pen) do
        local k = "enemy" .. t .. "Pen"
        savedPen[k] = { had = cfg.input[k] }
        local ctrl = cfg.varControls and cfg.varControls[k]
        local base = tonumber(cfg.input[k]) or tonumber(ctrl and ctrl.placeholder) or 0
        cfg.input[k] = base + v
      end
    end
    local calcFunc = build.calcsTab:GetMiscCalculator()
    return calcFunc({})
  end)
  cfg.modList, cfg.enemyModList = saved, savedEnemy
  for k, v in pairs(savedPen) do cfg.input[k] = v.had end
  if not ok then error(out) end
  return out
end
local function mapCheck(mods, enemy)
  local calcFunc = build.calcsTab:GetMiscCalculator()
  local base = calcFunc({}) -- the same calculation as with the mods, so the two compare
  local results, all, allEnemy = {}, {}, {}
  local enemyBy = {}
  for _, e in ipairs(enemy or {}) do if e.text then enemyBy[e.text] = e end end
  for i, text in ipairs(mods or {}) do
    local parsed, as = parsePlayerMod(text)
    local e = enemyBy[text]
    if parsed then
      local okc, out = pcall(withMods, { parsed })
      results[i] = okc and { text = text, as = as, after = pick(out) } or { text = text, as = as, error = tostring(out) }
      all[#all + 1] = parsed
    elseif e then
      local okc, out = pcall(withMods, {}, { e })
      results[i] = okc and { text = text, monster = true, after = pick(out) } or { text = text, monster = true, error = tostring(out) }
      allEnemy[#allEnemy + 1] = e
    else
      results[i] = { text = text }
    end
  end
  local r = { ok = true, before = pick(base), results = results }
  if #all > 0 or #allEnemy > 0 then local okc, out = pcall(withMods, all, allEnemy); if okc then r.all = pick(out) end end
  -- your main skill: its damage by type, whether it's a minion skill, leech and regeneration
  local o = build.calcsTab.mainOutput or {}
  local hand = o.MainHand or o
  local dmg = {}
  for _, t in ipairs({ "Physical", "Lightning", "Cold", "Fire", "Chaos" }) do
    local avg = num(hand[t .. "HitAverage"] or o[t .. "HitAverage"])
    local mn, mx = num(hand[t .. "Min"] or o[t .. "Min"]), num(hand[t .. "Max"] or o[t .. "Max"])
    if avg or mn or mx then dmg[t] = avg or ((mn or 0) + (mx or 0)) / 2 end
  end
  r.damage = dmg
  r.minion = (num(o.Minion and o.Minion.CombinedDPS) or 0) > 0 and not ((num(o.CombinedDPS) or 0) > (num(o.Minion.CombinedDPS) or 0))
  r.leech = num(o.LifeLeechGainRate) or num(o.LifeLeechRate) or num(o.LifeLeech)
  r.regen = num(o.LifeRegenRecovery)
  r.life = num(o.Life)
  return r
end

-- the checks the app asks for now and then live in server-checks.lua, next to this file (paths
-- relative to the working directory, like this script's own: Lua opens files with ANSI paths)
local checksFile = ((debug.getinfo(1, "S").source or ""):match("^@(.*[/\\])") or "") .. "server-checks.lua"
local checks = assert(loadfile(checksFile))({ GAME = GAME, num = num, pick = pick, makeItem = makeItem, pobSlot = pobSlot, skillState = skillState, restoreSkills = restoreSkills })
local gemCheck, anointCheck, bossCheck, affixNames, skillDps = checks.gemCheck, checks.anointCheck, checks.bossCheck, checks.affixNames, checks.skillDps
local runeCheck, runeApply, betterBases, genQuery, bestUniques = checks.runeCheck, checks.runeApply, checks.betterBases, checks.genQuery, checks.bestUniques
local craftOptions = checks.craftOptions


-- is a timeless jewel's lookup table here? Which jewel it is shows in its one mod line (its name can
-- be anything in a build: "Lethal Pride [13348; Wind Dancer]"). The table is a .zip (in parts for the
-- big one) in Data/TimelessJewelData.
local TIMELESS = {
  { "Bathed in the blood of", "GloriousVanity" }, { "Commanded leadership over", "LethalPride" },
  { "Denoted service of", "BrutalRestraint" }, { "Carved to glorify", "MilitantFaith" },
  { "Commissioned", "ElegantHubris" }, { "Remembrancing", "HeroicTragedy" },
}
local function timelessData(body)
  if not realInflate then return false end -- no zlib here: the tables can't be unpacked
  for _, t in ipairs(TIMELESS) do
    if tostring(body):find(t[1], 1, true) then
      for _, ext in ipairs({ ".zip", ".zip.part0" }) do
        local f = io.open("Data/TimelessJewelData/" .. t[2] .. ext, "rb")
        if f then f:close(); return true end
      end
      return false
    end
  end
  return false
end

local HEAVY = { setmain = true, load = true, equip = true, pairs = true, runeapply = true, skilldps = true, query = true, anoints = true, bosscheck = true, uniques = true }

reply(enc({ ready = true, version = pobVersion() }))

while true do
  local line = io.read("*l")
  if not line then break end
  local req = dkjson.decode(line)
  local id = req and req.id
  if type(req) ~= "table" then req = {} end
  local ok, res = pcall(function()
    if req.cmd == "load" then
      local xml = tostring(req.xml or "")
      local root = GAME == "poe1" and "PathOfBuilding" or "PathOfBuilding2"
      if not xml:match("^%s*<%?xml[^>]*>%s*<" .. root .. "[%s>]") and not xml:match("^%s*<" .. root .. "[%s>]") then
        if GAME == "poe2" and xml:match("<PathOfBuilding[%s>]") then return { ok = false, wrongGame = "poe1", error = "That's a Path of Building build for Path of Exile 1. Export it from Path of Building 2 (PoE2) instead." } end
        if GAME == "poe1" and xml:match("<PathOfBuilding2[%s>]") then return { ok = false, wrongGame = "poe2", error = "That's a Path of Building 2 build (Path of Exile 2). Export it from Path of Building Community (PoE1) instead." } end
        return { ok = false, error = GAME == "poe1" and "That isn't a Path of Building build." or "That isn't a Path of Building 2 build." }
      end
      -- PoB's XML reader quietly accepts a cut-off export as an empty character
      if not xml:match("</" .. root .. ">%s*$") then return { ok = false, error = "That build looks cut off (the export code wasn't copied whole). Copy it again from Path of Building." } end
      -- PoE1: only the newest passive trees come with the app; a build on an older one is moved to
      -- the newest (as Path of Building's own "convert to latest" does)
      local converted, newer, timeless
      if GAME == "poe1" and latestTreeVersion then
        local function ver(v) local a, b = tostring(v):match("^(%d+)_(%d+)"); return (tonumber(a) or 0) * 1000 + (tonumber(b) or 0) end
        xml = xml:gsub('treeVersion="([%w_]+)"', function(v)
          local f = io.open("TreeData/" .. v .. "/tree.lua", "r")
          if f then f:close(); return nil end
          converted = converted or v
          if ver(v) > ver(latestTreeVersion) then newer = true end
          return 'treeVersion="' .. latestTreeVersion .. '"'
        end)
        -- timeless jewels need lookup tables (Data/TimelessJewelData). The Legion ones come with the
        -- app; one whose table isn't here is taken out of its socket so the rest of the build loads
        local ids = {}
        for id, body in xml:gmatch('<Item%s[^>]-id="(%d+)"[^>]*>(.-)</Item>') do
          if (body:match("\nTimeless Jewel%s*\n") or body:match("\nTimeless Jewel%s*$")) and not timelessData(body) then ids[id] = true end
        end
        if next(ids) then
          xml = xml:gsub("<Socket [^>]*>", function(tag)
            local id = tag:match('itemId="(%d+)"')
            if id and ids[id] then timeless = (timeless or 0) + 1; return (tag:gsub('itemId="%d+"', 'itemId="0"')) end
            return nil
          end)
        end
      end
      if mainObject then mainObject.promptMsg = nil end
      loadBuildFromXML(xml, req.name or "build")
      local msg = mainObject and mainObject.promptMsg
      if msg then
        mainObject.promptMsg = nil
        -- just PoB's error, without its "Press Enter/Escape…" help and version lines
        msg = tostring(msg):gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("\n[^\n]*Press [^\n]*", ""):gsub("\nv%d[%w%.%-]*", ""):gsub("^%s*Error:%s*", ""):gsub("%s+$", "")
        return { ok = false, error = "Path of Building couldn't load this build: " .. msg }
      end
      if not (build and build.spec and build.calcsTab and build.calcsTab.mainOutput) then return { ok = false, error = "Path of Building couldn't load this build." } end
      local okc, campaign = pcall(addCampaignRewards)
      do local st = skillState(); pcall(addDefaultAttack); pcall(restoreSkills, st) end
      -- one full pass with everything in place: a build with no skills (or a hand-made one) can be
      -- left on PoB's first, level 1 pass, and every comparison would then start from that
      pcall(function() build.calcsTab:BuildOutput() end)
      local r = summary()
      if converted then r.treeConverted = { from = converted, to = latestTreeVersion, newer = newer or nil } end
      if timeless then r.timelessRemoved = timeless end
      if okc and campaign then r.campaignAdded = campaign end
      return r
    elseif req.cmd == "equip" then
      local st = skillState()
      local done = equip(req.items)
      pcall(addDefaultAttack) -- a new weapon has its own default attack
      pcall(restoreSkills, st) -- and the main skill is still the one it was
      local r = summary(); r.equipped = done
      return r
    elseif req.cmd == "query" then
      return genQuery(req)
    elseif req.cmd == "summary" then
      return summary()
    elseif req.cmd == "bosscheck" then
      return bossCheck(req)
    elseif req.cmd == "anoints" then
      return anointCheck(req)
    elseif req.cmd == "gemcheck" then
      return gemCheck(req)
    elseif req.cmd == "affixes" then
      return affixNames(req)
    elseif req.cmd == "mapcheck" then
      return mapCheck(req.mods or {}, req.enemy)
    elseif req.cmd == "pairs" then
      return { ok = true, results = evalPairs(req.pairs or {}) }
    elseif req.cmd == "eval" then
      return { ok = true, results = evalItems(req.items or {}) }
    elseif req.cmd == "bases" then
      return betterBases(req)
    elseif req.cmd == "uniques" then
      return bestUniques(req)
    elseif req.cmd == "craft" then
      return craftOptions(req)
    elseif req.cmd == "runes" then
      return runeCheck(req)
    elseif req.cmd == "runeapply" then
      return runeApply(req)
    elseif req.cmd == "skilldps" then
      return skillDps()
    elseif req.cmd == "skills" then
      return { ok = true, skills = skillChoices(req.dps) }
    elseif req.cmd == "setmain" then
      local found = setMain(req.pick)
      local r = summary(); r.mainPick = found and req.pick or nil; r.mainPickMissing = (req.pick and not found) or nil
      return r
    elseif req.cmd == "sheet" then
      return sheet()
    elseif req.cmd == "quit" then
      os.exit(0)
    end
    return { ok = false, error = "unknown command" }
  end)
  if not ok then res = { ok = false, error = tostring(res) } end
  res.id = id
  reply(enc(res))
  -- full recalculations leave a lot of garbage, and LuaJIT doesn't give the memory back once the heap
  -- has grown: collect after the heavy ones (after answering, so nobody waits for it). Measured: five
  -- build loads left ~405 MB without this, ~325 MB with it.
  if req and HEAVY[req.cmd] then collectgarbage("collect") end
end
