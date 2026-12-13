"""
AZMM Red Prophet: data updater
==============================
Fetches Arsenal's next match, the squad, team news and each player's last 3
matches from the free Fantasy Premier League (FPL) data, and saves it all to
data.json. The app reads data.json, so running this script "opens" the next round.

GitHub Actions runs it automatically (see .github/workflows/update-data.yml).
You can also run it yourself:   python update_data.py

Only uses tools that come with Python, so there is nothing to install.
"""

import json
import time
import urllib.request
from datetime import datetime, timezone

BASE = "https://fantasy.premierleague.com/api/"
POSITIONS = {1: "GK", 2: "DEF", 3: "MID", 4: "FWD"}
ORDER = {"GK": 0, "DEF": 1, "MID": 2, "FWD": 3}


def get(path):
    """Download one page of FPL data and turn it into Python dictionaries and lists."""
    request = urllib.request.Request(BASE + path, headers={"User-Agent": "Mozilla/5.0 (AZMM Red Prophet updater)"})
    for attempt in range(3):  # try up to 3 times if the server is busy
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return json.load(response)
        except Exception as error:
            if attempt == 2:
                raise
            print(f"  retrying {path} after error: {error}")
            time.sleep(5)


def next_arsenal_match(boot):
    """Find Arsenal's next match that hasn't kicked off yet."""
    teams = {t["id"]: t for t in boot["teams"]}
    arsenal = next(t for t in boot["teams"] if t["short_name"] == "ARS")
    now = datetime.now(timezone.utc).isoformat()
    # Use the full fixture list. "fixtures/?future=1" only covers gameweeks after the current one,
    # so once a gameweek's FPL deadline passed (e.g. Saturday 11:00), a Sunday match in that same
    # gameweek vanished and the app jumped to the following match a day early (Dec 2026 bug).
    upcoming = [
        f for f in get("fixtures/")
        if arsenal["id"] in (f["team_h"], f["team_a"]) and f["kickoff_time"] and f["kickoff_time"] > now
        and not f.get("started") and not f.get("finished")
    ]
    if not upcoming:
        raise SystemExit("No upcoming Arsenal match found in the FPL data.")
    f = min(upcoming, key=lambda x: x["kickoff_time"])
    home, away = teams[f["team_h"]], teams[f["team_a"]]
    return arsenal, {
        "id": f["id"],
        "home": home["name"],
        "away": away["name"],
        "homeShort": home["short_name"],
        "awayShort": away["short_name"],
        "kickoff": f["kickoff_time"],
        "arsenalHome": f["team_h"] == arsenal["id"],
        "competition": "Premier League",
    }


def last_three(player_id, teams):
    """A player's last 3 finished matches: opponent, score, minutes, goals, assists, clean sheet, bonus points."""
    history = get(f"element-summary/{player_id}/")["history"]
    finished = [h for h in history if h["team_h_score"] is not None][-3:]
    rows = []
    for h in finished:
        opponent = ("" if h["was_home"] else "@") + teams[h["opponent_team"]]["short_name"]
        rows.append([opponent, f'{h["team_h_score"]}-{h["team_a_score"]}', h["minutes"],
                     h["goals_scored"], h["assists"], h["clean_sheets"], h["bps"]])
    return rows


def last_finished_match(boot, arsenal):
    """Facts from Arsenal's most recent finished match, used to calculate fans' points."""
    teams = {t["id"]: t for t in boot["teams"]}
    done = [f for f in get("fixtures/")
            if arsenal["id"] in (f["team_h"], f["team_a"])
            and (f["finished"] or f["finished_provisional"]) and f["team_h_score"] is not None]
    if not done:
        return None
    f = max(done, key=lambda x: x["kickoff_time"])
    # Per-player match stats for that gameweek. (If Arsenal ever play twice in one
    # gameweek, these numbers would cover both games.)
    stats = {e["id"]: e["stats"] for e in get(f"event/{f['event']}/live/")["elements"]}
    players = []
    for p in boot["elements"]:
        s = stats.get(p["id"])
        if p["team"] != arsenal["id"] or not s or s["minutes"] == 0:
            continue
        players.append({
            "name": p["web_name"], "pos": POSITIONS[p["element_type"]],
            "starts": s.get("starts", 0), "minutes": s["minutes"],
            "goals": s["goals_scored"], "assists": s["assists"], "bps": s["bps"],
        })
    return {
        "id": f["id"], "home": teams[f["team_h"]]["name"], "away": teams[f["team_a"]]["name"],
        "homeGoals": f["team_h_score"], "awayGoals": f["team_a_score"],
        "arsenalHome": f["team_h"] == arsenal["id"], "kickoff": f["kickoff_time"],
        "finished": bool(f["finished"]), "players": players,
    }


def main():
    boot = get("bootstrap-static/")
    teams = {t["id"]: t for t in boot["teams"]}
    arsenal, match = next_arsenal_match(boot)
    print(f"Next match: {match['home']} v {match['away']} at {match['kickoff']}")

    players = []
    for p in boot["elements"]:
        # Skip other clubs, and players who have left Arsenal or are out on loan (u = unavailable, n = not available).
        if p["team"] != arsenal["id"] or p["status"] in ("u", "n"):
            continue
        players.append({
            "name": p["web_name"],
            "pos": POSITIONS[p["element_type"]],
            "status": p["status"],          # a = available, d = doubtful, i = injured, s = suspended
            "g": p["goals_scored"],
            "a": p["assists"],
            "xg": float(p["expected_goals"]),
            "form": float(p["form"]),
            "news": p["news"],
            "minutes": p["minutes"],
            "hist": last_three(p["id"], teams),
        })
        time.sleep(0.3)  # be polite to the FPL servers

    players.sort(key=lambda x: (ORDER[x["pos"]], -x["minutes"]))
    last = last_finished_match(boot, arsenal)
    if last:
        print(f"Last finished match: {last['home']} {last['homeGoals']}-{last['awayGoals']} {last['away']}")
    data = {"updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "match": match, "players": players,
            "lastMatch": last}

    with open("data.json", "w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=1)
    print(f"Saved data.json with {len(players)} players.")


if __name__ == "__main__":
    main()
