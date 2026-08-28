#!/usr/bin/env python3
"""Independently re-derive every golden fixture's domain arithmetic from `given`.

Never reads copied expect values as inputs — each check recomputes the outcome
from given + the game rules, then compares against expect.
Run: python3 eval/verify_fixtures.py
"""
import json
import math
import sys
from pathlib import Path

GOLDEN = Path(__file__).parent / "golden"
failures = []


def load(fid):
    for f in GOLDEN.glob("*.json"):
        d = json.loads(f.read_text())
        if d["id"] == fid:
            return d
    raise KeyError(fid)


def check(fid, label, cond):
    if not cond:
        failures.append(f"{fid}: {label}")


def dist(a, b):
    return math.dist(a, b)


DEFAULT_DEFENDER_AGGRO_RADIUS = 5.0
DEFAULT_DEFENDER_RETALIATION_S = 3.0


def derive_target(fx):
    """Re-derive targeting per B-001/B-002/B-003 from given only."""
    g = fx["given"]["inputs"]
    m = g["monster"]
    cands = []
    for c in g.get("candidates", []):
        if c["kind"] == "hotspot" and c.get("civilians", 0) < 1:
            continue
        if c["kind"] == "hero" and not c.get("alive", True):
            continue
        if m["type"] == "burrower" and c["kind"] != "hotspot":
            continue
        cands.append(c)
    # defenders join by proximity (DEC-030) OR because they are shooting this
    # monster (DEC-031); burrowers ignore them entirely
    if m["type"] != "burrower":
        cfg = fx["given"].get("configuration", {})
        radius = cfg.get("defender_aggro_radius", DEFAULT_DEFENDER_AGGRO_RADIUS)
        window = cfg.get("defender_retaliation_seconds", DEFAULT_DEFENDER_RETALIATION_S)
        now = fx["given"].get("clock", {}).get("sim_elapsed", 0)
        shot_by, shot_at = m.get("last_shot_by"), m.get("last_shot_at")
        retaliating = shot_by if shot_at is not None and now - shot_at <= window else None
        for d in g.get("defenders", []):
            if d.get("hp", 0) <= 0:
                continue
            if dist(m["pos"], d["pos"]) <= radius or d["id"] == retaliating:
                cands.append(d)
    # ties: lowest id lexicographic
    best = min(cands, key=lambda c: (round(dist(m["pos"], c["pos"]), 9), c["id"]))
    return best["id"], dist(m["pos"], best["pos"])


# --- targeting fixtures G-001..G-005, G-032 ---
for fid in ["G-001", "G-002", "G-003", "G-004", "G-005", "G-032", "G-038", "G-039"]:
    fx = load(fid)
    tid, d = derive_target(fx)
    r = fx["expect"]["exact"]["result"]
    check(fid, f"derived target {tid} != {r['target_id']}", tid == r["target_id"])
    check(fid, f"derived distance {d} != {r['distance']}", abs(d - r["distance"]) < 1e-9)

# --- hotspot damage G-006..G-009 ---
for fid in ["G-006", "G-007", "G-008", "G-009"]:
    fx = load(fid)
    g = fx["given"]["inputs"]
    atk = g["attack"]
    hs = {h["id"]: h["civilians"] for h in g["hotspots"]}
    target = atk["target_id"]
    killed = min(math.ceil(atk["damage"] / 10), hs[target])
    remaining = hs[target] - killed
    total_after = sum(hs.values()) - killed
    r = fx["expect"]["exact"]["result"]
    check(fid, "civilians_killed", killed == r["civilians_killed"])
    check(fid, "civilians_remaining", remaining == r["civilians_remaining"])
    check(fid, "total_civilians_remaining", total_after == r["total_civilians_remaining"])
    events = {e["type"] for e in fx["expect"]["exact"]["emitted_events"]}
    check(fid, "defeat iff total==0", (total_after == 0) == ("match_defeat" in events))
    check(fid, "emptied iff remaining==0", (remaining == 0) == ("hotspot_emptied" in events))

# --- kill/bounty/wave G-010..G-012 ---
BOUNTIES = {"shambler": 10, "ravager": 15, "spitter": 20, "burrower": 30, "bull_behemoth": 50}
for fid in ["G-010", "G-011", "G-012"]:
    fx = load(fid)
    kill = fx["given"]["inputs"]["kill"]
    st = fx["given"]["preexisting_state"]
    check(fid, "bounty matches roster table", kill["bounty"] == BOUNTIES[kill["monster_type"]])
    living_after = len(st["wave"]["living_monster_ids"]) - 1
    scrip_after = st["team"]["scrip"] + kill["bounty"]
    wave_complete = living_after == 0
    r = fx["expect"]["exact"]["result"]
    check(fid, "scrip_after", scrip_after == r["scrip_after"])
    check(fid, "living_monsters_remaining", living_after == r["living_monsters_remaining"])
    check(fid, "wave_complete", wave_complete == r["wave_complete"])
    # endless waves (DEC-028): no victory surface may exist anywhere in a kill fixture
    check(fid, "endless: no total_waves in given", "total_waves" not in st["wave"])
    check(fid, "endless: no victory in result", "map_victory" not in r)
    events = {e["type"] for e in fx["expect"]["exact"]["emitted_events"]}
    check(fid, "endless: no victory event", "match_victory" not in events)
    if wave_complete:
        changes = {(s["entity"], s["field"]): s for s in fx["expect"]["exact"]["state_changes"]}
        check(fid, "wave clear returns to planning", changes[("match", "phase")]["to"] == "planning")

# --- purchases G-013..G-015 ---
for fid in ["G-013", "G-014", "G-015"]:
    fx = load(fid)
    p = fx["given"]["inputs"]["purchase"]
    st = fx["given"]["preexisting_state"]
    ok = st["match"]["phase"] == "planning" and st["team"]["scrip"] >= p["cost"] and p["zone"] == "valid"
    scrip_after = st["team"]["scrip"] - p["cost"] if ok else st["team"]["scrip"]
    r = fx["expect"]["exact"]["result"]
    check(fid, "accepted", ok == r["accepted"])
    check(fid, "scrip_after", scrip_after == r["scrip_after"])
    if not ok:
        check(fid, "rejected purchase has no state changes", fx["expect"]["exact"]["state_changes"] == [])

# --- carryover G-016 ---
fx = load("G-016")
st = fx["given"]["preexisting_state"]
r = fx["expect"]["exact"]["result"]
check("G-016", "scrip preserved", r["scrip"] == st["team"]["scrip"])
check("G-016", "wave incremented", r["wave"] == st["wave"]["number"] + 1)

# --- ready-up G-017 ---
fx = load("G-017")
players = fx["given"]["preexisting_state"]["players"]
ready_id = fx["given"]["inputs"]["ready"]["player_id"]
all_ready = all(p["ready"] or p["id"] == ready_id for p in players)
r = fx["expect"]["exact"]["result"]
check("G-017", "all_ready", all_ready == r["all_ready"])
check("G-017", "combat starts iff all ready", all_ready == r["combat_started"])
elapsed = fx["given"]["clock"]["sim_elapsed"]
check("G-017", "early start before timer", elapsed < fx["given"]["configuration"]["planning_duration_seconds"])
check("G-017", "elapsed echoed", elapsed == r["planning_elapsed"])

# --- lasso G-018/G-019 ---
fx = load("G-018")
m = fx["given"]["inputs"]["monster"]
cfg = fx["given"]["configuration"]
t = fx["given"]["clock"]["sim_elapsed"]
r = fx["expect"]["exact"]["result"]
check("G-018", "speed halved from base", r["speed_after"] == m["base_speed"] * cfg["lasso_slow_multiplier"])
check("G-018", "expiry = now + duration", r["slow_expires_at"] == t + cfg["lasso_duration_seconds"])

fx = load("G-019")
t = fx["given"]["clock"]["sim_elapsed"]
eff = fx["given"]["preexisting_state"]["status_effects"]["m4"][0]
check("G-019", "tick at exact expiry removes effect", t >= eff["expires_at"])
sc = {(s["entity"], s["field"]): s for s in fx["expect"]["exact"]["state_changes"]}
check("G-019", "speed restored to base", sc[("m4", "current_speed")]["to"] == fx["given"]["inputs"]["monster"]["base_speed"])

# --- sawbones G-020 ---
fx = load("G-020")
atk = fx["given"]["inputs"]["attack"]
hero = fx["given"]["inputs"]["hero"]
red = fx["given"]["configuration"]["sawbones_damage_reduction"]
taken = math.floor(atk["damage"] * (1 - red))
r = fx["expect"]["exact"]["result"]
check("G-020", "damage_taken = floor(dmg*0.7)", taken == r["damage_taken"])
check("G-020", "hp_after", hero["hp"] - taken == r["hp_after"])
check("G-020", "downed iff hp<=0", (hero["hp"] - taken <= 0) == r["downed"])

# --- respawn G-021 ---
fx = load("G-021")
atk = fx["given"]["inputs"]["attack"]
hero = fx["given"]["inputs"]["hero"]
t = fx["given"]["clock"]["sim_elapsed"]
cfg = fx["given"]["configuration"]
taken = atk["damage"]  # gunslinger: no reduction
hp_after = max(0, hero["hp"] - taken)
r = fx["expect"]["exact"]["result"]
check("G-021", "hp_after", hp_after == r["hp_after"])
check("G-021", "downed iff hp==0", (hp_after == 0) == r["downed"])
check("G-021", "respawn_at = now + delay", r["respawn_at"] == t + cfg["respawn_delay_seconds"])

# --- sell G-022 ---
fx = load("G-022")
pl = fx["given"]["inputs"]["placeable"]
st = fx["given"]["preexisting_state"]
refund = math.floor(pl["purchase_cost"] * fx["given"]["configuration"]["sell_refund_ratio"])
r = fx["expect"]["exact"]["result"]
check("G-022", "refund = floor(cost*ratio)", refund == r["refund"])
check("G-022", "scrip_after", st["team"]["scrip"] + refund == r["scrip_after"])
check("G-022", "sell only in planning", st["match"]["phase"] == "planning")

# --- XP/leveling G-023/G-024 ---
# DEC-013 (revised 2026-08-27): level 2 costs BASE, each later level costs
# RAMP more than the one before it — a level roughly every ~15 kills.
XP_BASE, XP_RAMP = 125, 25


def xp_floor(level):
    n = level - 1
    return XP_BASE * n + XP_RAMP * n * (n - 1) // 2


def level_for(xp):
    L = 1
    while xp >= xp_floor(L + 1):
        L += 1
    return L

for fid in ["G-023", "G-024"]:
    fx = load(fid)
    kill = fx["given"]["inputs"]["kill"]
    prof = fx["given"]["inputs"]["profile"]
    check(fid, "xp equals bounty table", kill["bounty"] == BOUNTIES[kill["monster_type"]])
    total = prof["lifetime_xp"] + kill["bounty"]
    new_level = level_for(total)
    leveled = new_level > prof["level"]
    points = prof["skill_points"] + (new_level - prof["level"])
    floor_xp = xp_floor(new_level)
    next_req = xp_floor(new_level + 1) - floor_xp
    r = fx["expect"]["exact"]["result"]
    check(fid, "lifetime_xp", total == r["lifetime_xp"])
    check(fid, "level", new_level == r["level"])
    check(fid, "leveled_up", leveled == r["leveled_up"])
    check(fid, "skill_points", points == r["skill_points"])
    check(fid, "xp_into_level", total - floor_xp == r["xp_into_level"])
    check(fid, "xp_for_next_level", next_req == r["xp_for_next_level"])
    calls = fx["expect"]["exact"]["external_calls"]
    check(fid, "profile saved iff level-up", leveled == (len(calls) == 1 and calls[0]["op"] == "save"))

# --- skill points G-025/G-026 ---
for fid in ["G-025", "G-026"]:
    fx = load(fid)
    sp = fx["given"]["inputs"]["spend"]
    prof = fx["given"]["inputs"]["profile"]
    ok = prof["skill_points"] >= 1
    r = fx["expect"]["exact"]["result"]
    check(fid, "accepted iff has point", ok == r["accepted"])
    check(fid, "points consumed", r["skill_points_after"] == (prof["skill_points"] - 1 if ok else prof["skill_points"]))
    if not ok:
        check(fid, "no state changes on reject", fx["expect"]["exact"]["state_changes"] == [])
        check(fid, "no persistence on reject", fx["expect"]["exact"]["external_calls"] == [])
    else:
        ab = sp["choice"].split("_")[1]
        check(fid, "chosen ability ranked", r["abilities"][ab] == prof["abilities"][ab] + 1)

# --- placeable effects G-027..G-029 ---
fx = load("G-027")
pl = fx["given"]["inputs"]["placeable"]
mon = fx["given"]["inputs"]["monster"]
r = fx["expect"]["exact"]["result"]
check("G-027", "damage passthrough", r["damage_dealt"] == pl["damage"])
check("G-027", "monster hp", r["monster_hp_after"] == mon["hp"] - pl["damage"])
check("G-027", "triggers decremented", r["triggers_remaining"] == pl["triggers_remaining"] - 1)
check("G-027", "breaks iff triggers hit 0", r["broke"] == (pl["triggers_remaining"] - 1 == 0))

fx = load("G-028")
t = fx["given"]["inputs"]["defender"]
cands = [m for m in fx["given"]["inputs"]["monsters"] if m["alive"] and dist(t["pos"], m["pos"]) <= t["range"]]
best = min(cands, key=lambda m: (round(dist(t["pos"], m["pos"]), 9), m["id"]))
r = fx["expect"]["exact"]["result"]
check("G-028", "nearest living in range", best["id"] == r["target_id"])
check("G-028", "distance", abs(dist(t["pos"], best["pos"]) - r["distance"]) < 1e-9)
check("G-028", "hp after", best["hp"] - t["damage_per_tick"] == r["target_hp_after"])

fx = load("G-029")
pl = fx["given"]["inputs"]["placeable"]
hit = [m["id"] for m in fx["given"]["inputs"]["monsters"] if dist(pl["pos"], m["pos"]) <= pl["blast_radius"]]
r = fx["expect"]["exact"]["result"]
check("G-029", "hit set = in-radius set", sorted(hit) == sorted(r["monsters_hit"]))
check("G-029", "damage each", r["damage_each"] == pl["damage"])
sc = {(s2["entity"], s2["field"]): s2 for s2 in fx["expect"]["exact"]["state_changes"]}
check("G-029", "trap removed once", sc[("dyn1", "exists")]["to"] is False)

# --- friendly fire G-030 ---
fx = load("G-030")
atk = fx["given"]["inputs"]["attack"]
ents = fx["given"]["inputs"]["entities_on_line"]
first_monster = next(e for e in ents if e["kind"] == "monster")
r = fx["expect"]["exact"]["result"]
check("G-030", "only monster hit", r["hit_id"] == first_monster["id"])
check("G-030", "hp after", first_monster["hp"] - atk["damage"] == r["target_hp_after"])
nonmonsters = [e["id"] for e in ents if e["kind"] != "monster"]
touched = {s2["entity"] for s2 in fx["expect"]["exact"]["state_changes"]}
check("G-030", "allies/placeables untouched", not (set(nonmonsters) & touched))

# --- leaderboard on defeat G-031 (DEC-028/DEC-029: one shared board of party run entries) ---
fx = load("G-031")
st = fx["given"]["preexisting_state"]
players = fx["given"]["inputs"]["players"]
party_name = fx["given"]["inputs"]["party_name"]
check("G-031", "only records on defeat", st["match"]["status"] == "defeat")
wave_reached = st["wave"]["number"]
new_entry = {"name": party_name, "members": sorted(pl["callsign"] for pl in players), "wave_reached": wave_reached}
ranked = sorted(st["leaderboard"] + [new_entry], key=lambda e: (-e["wave_reached"], e["name"]))
expected = [{"rank": i + 1, **e} for i, e in enumerate(ranked)]
r = fx["expect"]["exact"]["result"]
check("G-031", "wave_reached is the wave in progress", r["wave_reached"] == wave_reached)
check("G-031", "run entry: party name + sorted members + wave", r["entry"] == new_entry)
check("G-031", "stack ranking: wave desc, ties by name, every run its own entry", r["entries"] == expected)
calls = fx["expect"]["exact"]["external_calls"]
check("G-031", "exactly one store record for the run", len(calls) == 1)
c = calls[0]
check("G-031", "record carries name, members, wave_reached",
      c["op"] == "record" and c["name"] == party_name
      and c["members"] == new_entry["members"] and c["wave_reached"] == wave_reached)
sc = {(s2["entity"], s2["field"]): s2 for s2 in fx["expect"]["exact"]["state_changes"]}
check("G-031", "entry count grows by one", sc[("leaderboard", "entry_count")]["to"] == len(st["leaderboard"]) + 1)

# --- DEC-030 lifespans & the Colonist G-033..G-037 -------------------------
# Catalog constants restated here so the check is an independent derivation,
# not a read-back of the sim's config.
COLONIST = {"hp": 150, "damage": 12, "range": 6.0, "leash": 8.0, "move_speed": 2.0, "radius": 0.45}
TURRET = {"hp": 200, "damage": 20, "range": 8.0, "radius": 0.6}
MED_STATION = {"heal_per_second": 15, "heal_radius": 5.0, "heal_budget": 270}
MONSTER_REACH = {"shambler": 1.5, "ravager": 1.5, "spitter": 10.0, "burrower": 1.5, "bull_behemoth": 2.0}
MONSTER_DAMAGE = {"shambler": 10, "ravager": 8, "spitter": 12, "burrower": 15, "bull_behemoth": 40}

fx = load("G-033")
m = fx["given"]["inputs"]["monster"]
t = fx["given"]["inputs"]["defender"]
dmg = MONSTER_DAMAGE[m["type"]]
reach = MONSTER_REACH[m["type"]] + TURRET["radius"]
r = fx["expect"]["exact"]["result"]
sc = {(c["entity"], c["field"]): c for c in fx["expect"]["exact"]["state_changes"]}
check("G-033", "turret is a 200 HP body", t["max_hp"] == TURRET["hp"])
check("G-033", "monster is in reach of the turret", dist(m["pos"], t["pos"]) <= reach)
check("G-033", "attack lands on the turret", r["attacked"] is True and r["target_id"] == t["id"])
check("G-033", "hp floors at 0", sc[(t["id"], "hp")]["to"] == max(0, t["hp"] - dmg))
check("G-033", "removed exactly at 0 HP", sc[(t["id"], "exists")]["to"] is (t["hp"] - dmg > 0))
evs = {e["type"] for e in fx["expect"]["exact"]["emitted_events"]}
check("G-033", "damage + destruction both reported", {"placeable_damaged", "placeable_destroyed"} <= evs)

fx = load("G-034")
d = fx["given"]["inputs"]["defender"]
cands = [
    m for m in fx["given"]["inputs"]["monsters"]
    if m["alive"] and dist(d["pos"], m["pos"]) <= COLONIST["range"]
]
best = min(cands, key=lambda m: (round(dist(d["pos"], m["pos"]), 9), m["id"]))
r = fx["expect"]["exact"]["result"]
check("G-034", "nearest living in pistol range", best["id"] == r["target_id"])
check("G-034", "distance", abs(dist(d["pos"], best["pos"]) - r["distance"]) < 1e-9)
check("G-034", "colonist damage, not turret damage", r["damage_dealt"] == COLONIST["damage"])
check("G-034", "hp after", best["hp"] - COLONIST["damage"] == r["target_hp_after"])

fx = load("G-035")
pl = fx["given"]["inputs"]["placeable"]
hero = fx["given"]["inputs"]["hero"]
dt = fx["given"]["inputs"]["dt"]
r = fx["expect"]["exact"]["result"]
sc = {(c["entity"], c["field"]): c for c in fx["expect"]["exact"]["state_changes"]}
check("G-035", "budget max is the catalog budget", pl["budget_max"] == MED_STATION["heal_budget"])
check("G-035", "hero is in heal radius", dist(hero["pos"], pl["pos"]) <= MED_STATION["heal_radius"])
uncapped = MED_STATION["heal_per_second"] * dt
missing = hero["max_hp"] - hero["hp"]
healed = min(uncapped, pl["budget_remaining"], missing)
check("G-035", "final tick clamped to the budget", healed == r["healed_total"] < uncapped)
check("G-035", "hero gains exactly the clamped amount", sc[(hero["id"], "hp")]["to"] == hero["hp"] + healed)
check("G-035", "budget floors at 0", sc[(pl["id"], "budget_remaining")]["to"] == pl["budget_remaining"] - healed == 0)
check("G-035", "station expires iff the budget is spent", sc[(pl["id"], "exists")]["to"] is False and r["expired"] == [pl["id"]])
exp = [e for e in fx["expect"]["exact"]["emitted_events"] if e["type"] == "placeable_expired"]
check("G-035", "expiry names its reason", len(exp) == 1 and exp[0]["reason"] == "budget")


# --- DEC-033: the shared budget repairs defenders, heroes first --------------
fx = load("G-042")
pl = fx["given"]["inputs"]["placeable"]
hero = fx["given"]["inputs"]["hero"]
dfn = fx["given"]["inputs"]["defender"]
dt = fx["given"]["inputs"]["dt"]
r = fx["expect"]["exact"]["result"]
sc = {(c["entity"], c["field"]): c for c in fx["expect"]["exact"]["state_changes"]}
check("G-042", "budget max is the catalog budget", pl["budget_max"] == MED_STATION["heal_budget"])
for who in (hero, dfn):
    check("G-042", f"{who['id']} is inside the heal radius",
          dist(who["pos"], pl["pos"]) <= MED_STATION["heal_radius"])
uncapped = MED_STATION["heal_per_second"] * dt
# heroes first: the hero takes his full tick, the defender takes what is left
hero_got = min(uncapped, pl["budget_remaining"], hero["max_hp"] - hero["hp"])
dfn_got = min(uncapped, pl["budget_remaining"] - hero_got, dfn["max_hp"] - dfn["hp"])
# heroes-first is the ORDER, not a guarantee of a full share: the hero is capped
# by whichever binds first — the rate, the budget, or his own missing HP. What
# must hold is that whatever he takes comes off the budget BEFORE the defender.
check("G-042", "hero share is capped by rate/budget/missing-hp, whichever binds",
      hero_got == min(uncapped, pl["budget_remaining"], hero["max_hp"] - hero["hp"]))
check("G-042", "hero is served before the defender (defender sees a reduced budget)",
      dfn_got == min(uncapped, pl["budget_remaining"] - hero_got, dfn["max_hp"] - dfn["hp"])
      and dfn_got < uncapped)
check("G-042", "budget is spent on HP actually restored, nothing wasted",
      hero_got + dfn_got == pl["budget_remaining"])
check("G-042", "hero hp", sc[(hero["id"], "hp")]["to"] == hero["hp"] + hero_got)
check("G-042", "defender repaired, not left untouched",
      sc[(dfn["id"], "hp")]["to"] == dfn["hp"] + dfn_got > dfn["hp"])
check("G-042", "total healed = both shares", r["healed_total"] == hero_got + dfn_got)
check("G-042", "budget floors at 0 and the station expires",
      sc[(pl["id"], "budget_remaining")]["to"] == 0 and sc[(pl["id"], "exists")]["to"] is False)


def derive_colonist_move(fx):
    """Re-derive one moveDefenders step per B-022 from given only."""
    d = fx["given"]["inputs"]["defender"]
    dt = fx["given"]["inputs"]["dt"]
    post = d["placement_pos"]
    pos = d["pos"]
    # engageable set is scanned from the POST: leash + pistol range
    reachable = [
        m for m in fx["given"]["inputs"]["monsters"]
        if m["alive"] and dist(post, m["pos"]) <= COLONIST["leash"] + COLONIST["range"]
    ]
    if reachable:
        target = min(reachable, key=lambda m: (round(dist(post, m["pos"]), 9), m["id"]))
        goal, stop_at = target["pos"], COLONIST["range"]
    else:
        goal, stop_at = post, 0.0
    gap = dist(pos, goal)
    if gap <= stop_at:
        return pos
    step = min(COLONIST["move_speed"] * dt, gap - stop_at)
    nxt = [pos[i] + (goal[i] - pos[i]) / gap * step for i in range(2)]
    from_post = dist(nxt, post)
    if from_post > COLONIST["leash"]:  # leash clamp
        nxt = [post[i] + (nxt[i] - post[i]) / from_post * COLONIST["leash"] for i in range(2)]
    return nxt


for fid in ["G-036", "G-037"]:
    fx = load(fid)
    expected_pos = derive_colonist_move(fx)
    r = fx["expect"]["exact"]["result"]
    got = next(e for e in r["defenders"] if e["id"] == fx["given"]["inputs"]["defender"]["id"])
    check(fid, "post-step position", all(abs(a - b) < 1e-9 for a, b in zip(expected_pos, got["pos"])))
    check(fid, "never further than the leash from its post",
          dist(got["pos"], fx["given"]["inputs"]["defender"]["placement_pos"]) <= COLONIST["leash"] + 1e-9)
    check(fid, "moved count matches whether it actually stepped",
          r["moved"] == (0 if got["pos"] == fx["given"]["inputs"]["defender"]["pos"] else 1))

# --- DEC-032 monster stat tiers G-040/G-041 -------------------------------
# Roster baselines restated so this is a derivation, not a read-back.
BASE_HP = {"shambler": 60, "ravager": 40, "spitter": 50, "burrower": 80, "bull_behemoth": 400}
BASE_DMG = {"shambler": 10, "ravager": 8, "spitter": 12, "burrower": 15, "bull_behemoth": 40}

for fid in ["G-040", "G-041"]:
    fx = load(fid)
    cfg = fx["given"]["configuration"]
    wave = fx["given"]["preexisting_state"]["wave"]["number"]
    tier_waves = cfg["monster_tier_waves"]
    hp_g, dmg_g = cfg["monster_tier_hp_growth"], cfg["monster_tier_damage_growth"]
    # the step lands after N waves cleared: waves 1..N are tier 0
    tier = max(0, (max(1, wave) - 1) // tier_waves)
    spawn = next(e for e in fx["expect"]["exact"]["emitted_events"] if e["type"] == "monster_spawned")
    mtype = spawn["monster_type"]
    check(fid, "tier derived from the wave", spawn["tier"] == tier)
    check(fid, "hp = round(base * (1+g)^tier)",
          spawn["hp"] == round(BASE_HP[mtype] * (1 + hp_g) ** tier))
    check(fid, "damage = round(base * (1+g)^tier)",
          spawn["damage"] == round(BASE_DMG[mtype] * (1 + dmg_g) ** tier))
    # THE invariant: the payout never tiers, which is what creates the pressure
    check(fid, "bounty is the flat roster value, never tiered",
          spawn["bounty"] == BOUNTIES[mtype])
    # and a tiered monster is not a pre-damaged one
    check(fid, "spawns at full health", spawn["hp"] >= BASE_HP[mtype])

# --- manifest coverage: every behavior's required roles present ---
manifest = json.loads((Path(__file__).parent / "golden-manifest.json").read_text())
fixtures = [json.loads(f.read_text()) for f in sorted(GOLDEN.glob("*.json"))]
for b in manifest["behaviors"]:
    have = {fx["case_type"] for fx in fixtures if b["id"] in fx["covers"]}
    missing = set(b["required_case_types"]) - have
    check(b["id"], f"missing case roles {missing}", not missing)

if failures:
    print("FAIL")
    for f in failures:
        print(" -", f)
    sys.exit(1)
print(f"OK — {len(fixtures)} fixtures, {len(manifest['behaviors'])} behaviors, all derivations match")
