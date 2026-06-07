#!/usr/bin/env python3
"""
Parse Ace Attorney transcript TXT files into structured JSON.
Data source: local .txt files only — no external content.
"""

import json
import re
import hashlib
from pathlib import Path
from datetime import datetime

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "data" / "transcripts.json"

MONTHS = {
    "january": 1, "february": 2, "march": 3, "april": 4,
    "may": 5, "june": 6, "july": 7, "august": 8,
    "september": 9, "october": 10, "november": 11, "december": 12,
}

TIME_LINE = re.compile(
    r"^(\d{1,2}(?:st|nd|rd|th)\s+\w+(?:,\s+\d{1,2}:\d{2}\s+[ap]\.m\.)?)\s*$",
    re.IGNORECASE,
)

SPEAKER_LINE = re.compile(r"^(.+):\s*$")

COURT_RECORD_ADD = re.compile(
    r"^(.+?) has been entered into the Court Record\.?\s*$", re.IGNORECASE
)
COURT_RECORD_UPDATE = re.compile(
    r"^The details of (.+?) have been updated in the Court Record\.?\s*$",
    re.IGNORECASE,
)
PRESENT_LINE = re.compile(r"^Present\s+(.+)$", re.IGNORECASE)
EXAMINE_LINE = re.compile(r"^Examine\s+", re.IGNORECASE)
LEADS_TO = re.compile(r"^Leads to:\s*$", re.IGNORECASE)
EXAMINE_SUBAREA = re.compile(
    r"^(front of|back of|insignia|inside|other side|rotate|flip|take a)",
    re.IGNORECASE,
)

BRANCH_CHOICES = {
    "wait and see",
    "better not",
    "nothing in particular",
    "yes ryunosuke",
    "hold it ryunosuke",
    "contains no poison",
    "practical applications",
    "take a close look at the print.",
}

CHAPTER_ORDER = re.compile(r"^(?:Chapter|Dlc)\s*(\d+)", re.IGNORECASE)

# 故事内年份：第 1 章与 Dlc1 发生于第一年，其余主线/DLC 为第二年
def get_story_year(chapter_title: str, chapter_order: int) -> int:
    lower = chapter_title.lower()
    if re.match(r"^chapter\s+1\b", lower) or re.match(r"^dlc1\b", lower):
        return 1
    return 2


def file_sort_key(path: Path) -> tuple:
    name = path.stem
    m = CHAPTER_ORDER.match(name)
    if m:
        num = int(m.group(1))
        prefix = 0 if name.lower().startswith("chapter") else 1
        return (prefix, num, name.lower())
    return (2, 0, name.lower())


def parse_time_sort_key(time_str: str) -> dict | None:
    m = re.match(
        r"(\d{1,2})(?:st|nd|rd|th)\s+(\w+)(?:,\s+(\d{1,2}):(\d{2})\s+([ap])\.m\.)?",
        time_str.strip(),
        re.IGNORECASE,
    )
    if not m:
        return None
    month = MONTHS.get(m.group(2).lower())
    if not month:
        return None
    day = int(m.group(1))
    hour, minute, ampm = 0, 0, 0
    if m.group(3):
        hour = int(m.group(3))
        minute = int(m.group(4))
        ampm = 0 if m.group(5).lower() == "a" else 1
        if ampm == 1 and hour != 12:
            hour += 12
        elif ampm == 0 and hour == 12:
            hour = 0
    return {"month": month, "day": day, "hour": hour, "minute": minute, "raw": time_str}


def make_id(*parts: str) -> str:
    return hashlib.md5("|".join(parts).encode()).hexdigest()[:12]


def is_branch_choice(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    if stripped.lower() in BRANCH_CHOICES:
        return True
    if stripped.lower().startswith("answer "):
        return True
    if stripped.lower().startswith("if "):
        return True
    return False


def classify_special(line: str) -> str | None:
    stripped = line.strip()
    if not stripped:
        return None
    if LEADS_TO.match(stripped):
        return "branch_result_header"
    if COURT_RECORD_ADD.match(stripped) or COURT_RECORD_UPDATE.match(stripped):
        return "prop_event"
    if PRESENT_LINE.match(stripped):
        return "prop_event"
    if stripped.lower() == "examine evidence":
        return "examine_evidence"
    if EXAMINE_LINE.match(stripped):
        return "branch_choice"
    if is_branch_choice(stripped):
        return "branch_choice"
    return None


def parse_prop_event(stripped: str) -> dict:
    m = COURT_RECORD_ADD.match(stripped)
    if m:
        return {
            "type": "prop_event",
            "subtype": "court_record_add",
            "text": stripped,
            "evidenceName": m.group(1).strip(),
        }
    m = COURT_RECORD_UPDATE.match(stripped)
    if m:
        return {
            "type": "prop_event",
            "subtype": "court_record_update",
            "text": stripped,
            "evidenceName": m.group(1).strip(),
        }
    m = PRESENT_LINE.match(stripped)
    if m:
        return {
            "type": "prop_event",
            "subtype": "present",
            "text": stripped,
            "evidenceName": m.group(1).strip(),
        }
    return {"type": "prop_event", "subtype": "other", "text": stripped}


def peek_evidence_name_after_examine(lines: list[str], start: int) -> tuple[str | None, int]:
    i = start
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1
            continue
        if TIME_LINE.match(stripped) or is_speaker_line(line):
            return None, start
        if classify_special(stripped) in ("branch_result_header", "prop_event", "examine_evidence"):
            return None, start
        if stripped.lower().startswith("leads back to"):
            return None, start
        if EXAMINE_LINE.match(stripped):
            i += 1
            continue
        if EXAMINE_SUBAREA.match(stripped):
            i += 1
            continue
        if len(stripped) > 80 or ". " in stripped:
            i += 1
            continue
        return stripped, i + 1
    return None, start


def is_speaker_line(line: str) -> bool:
    if line.count(":") != 1:
        return False
    m = SPEAKER_LINE.match(line)
    if not m:
        return False
    name = m.group(1).strip()
    lower = name.lower()
    if lower in ("leads to", "leads back to") or lower.startswith("leads back to"):
        return False
    if len(name) > 48:
        return False
    if ". " in name:
        return False
    if lower.startswith(("after ", "it was ", "when ", "before ", "during ")):
        return False
    if " said to " in lower or " clearing " in lower:
        return False
    word_count = len(name.split())
    if word_count > 5:
        return False
    return True


def get_speaker(line: str) -> str:
    return SPEAKER_LINE.match(line).group(1).strip()


def is_monologue(text: str) -> bool:
    t = text.strip()
    return t.startswith("(") and ")" in t


def has_meaningful_dialogue(text: str) -> bool:
    if not text or not text.strip():
        return False
    stripped = text.strip()
    if re.fullmatch(r"\.+", stripped):
        return False
    return True


def collect_dialogue(lines: list[str], start: int) -> tuple[str, int]:
    """Collect dialogue lines after speaker header until break."""
    parts = []
    i = start
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            if parts:
                break
            i += 1
            continue
        if TIME_LINE.match(line.strip()):
            break
        if is_speaker_line(line):
            break
        special = classify_special(line)
        if special:
            break
        parts.append(line.strip())
        i += 1
    return " ".join(parts), i


def parse_file(path: Path, chapter_index: int) -> dict:
    raw = path.read_text(encoding="utf-8")
    lines = raw.splitlines()
    chapter_id = make_id(path.stem, str(chapter_index))
    title = path.stem.replace(" - Transcript", "")

    scenes = []
    characters: set[str] = set()
    current_scene = None
    entry_global = 0

    def ensure_scene(time_str: str | None, location: str | None):
        nonlocal current_scene
        scene_id = make_id(chapter_id, time_str or "", location or "", str(len(scenes)))
        sort_key = parse_time_sort_key(time_str) if time_str else None
        current_scene = {
            "id": scene_id,
            "time": time_str,
            "location": location,
            "timeSortKey": sort_key,
            "entries": [],
        }
        scenes.append(current_scene)

    def add_entry(entry: dict):
        nonlocal entry_global
        entry["id"] = make_id(chapter_id, str(entry_global))
        entry_global += 1
        if current_scene is None:
            ensure_scene(None, None)
        current_scene["entries"].append(entry)

    i = 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        if TIME_LINE.match(stripped):
            time_str = stripped
            location = None
            if i + 1 < len(lines):
                nxt = lines[i + 1].strip()
                if nxt and not is_speaker_line(lines[i + 1]) and not TIME_LINE.match(nxt):
                    special = classify_special(nxt)
                    if not special and not LEADS_TO.match(nxt):
                        location = nxt
                        i += 2
                        ensure_scene(time_str, location)
                        continue
            i += 1
            ensure_scene(time_str, location)
            continue

        if is_speaker_line(line):
            speaker = get_speaker(line)
            i += 1
            text, i = collect_dialogue(lines, i)
            if not has_meaningful_dialogue(text):
                continue
            characters.add(speaker)
            add_entry({
                "type": "dialogue",
                "speaker": speaker,
                "text": text,
                "isMonologue": is_monologue(text),
            })
            continue

        special = classify_special(stripped)
        if stripped.lower().startswith("leads back to"):
            add_entry({"type": "branch_choice", "text": stripped})
            i += 1
            continue

        if special == "branch_result_header":
            i += 1
            result_text = ""
            if i < len(lines) and lines[i].strip():
                result_text = lines[i].strip().strip('"')
                i += 1
            add_entry({"type": "branch_result", "text": result_text})
            continue

        if special == "examine_evidence":
            i += 1
            name, next_i = peek_evidence_name_after_examine(lines, i)
            entry = {
                "type": "prop_event",
                "subtype": "examine",
                "text": stripped,
            }
            if name:
                entry["evidenceName"] = name
                i = next_i
            add_entry(entry)
            continue

        if special == "prop_event":
            add_entry(parse_prop_event(stripped))
            i += 1
            continue

        if special == "branch_choice":
            add_entry({"type": "branch_choice", "text": stripped})
            i += 1
            continue

        add_entry({"type": "narration", "text": stripped})
        i += 1

    if not scenes:
        ensure_scene(None, None)

    return {
        "id": chapter_id,
        "fileName": path.name,
        "title": title,
        "order": chapter_index,
        "storyYear": get_story_year(title, chapter_index),
        "scenes": scenes,
        "characters": sorted(characters),
    }


def build_timeline(chapters: list[dict]) -> list[dict]:
    items = []
    for ch in chapters:
        story_year = get_story_year(ch["title"], ch["order"])
        for scene_idx, scene in enumerate(ch["scenes"]):
            if not scene.get("time"):
                continue
            sort_key = scene.get("timeSortKey") or {}
            items.append({
                "sceneId": scene["id"],
                "chapterId": ch["id"],
                "chapterTitle": ch["title"],
                "time": scene["time"],
                "location": scene.get("location"),
                "timeSortKey": sort_key,
                "storyYear": story_year,
                "chapterOrder": ch["order"],
                "sceneIndex": scene_idx,
            })

    def sort_key(item):
        sk = item.get("timeSortKey") or {}
        return (
            item.get("storyYear", 2),
            sk.get("month", 99),
            sk.get("day", 99),
            sk.get("hour", 99),
            sk.get("minute", 99),
            item["chapterOrder"],
            item.get("sceneIndex", 0),
        )

    items.sort(key=sort_key)
    return items


def normalize_evidence_key(name: str) -> str:
    return re.sub(r"\s+", " ", name.lower().strip())


SKIP_EVIDENCE_NAMES = {
    "anything else", "anyone else", "anywhere else",
    "yes ryunosuke", "better not", "wait and see",
    "nothing in particular", "hold it ryunosuke",
}


def build_evidence_index(chapters: list[dict]) -> list[dict]:
    result = []
    for ch in chapters:
        items_map: dict[str, dict] = {}

        def record(name: str, event_type: str, entry: dict, scene: dict) -> None:
            if not name or normalize_evidence_key(name) in SKIP_EVIDENCE_NAMES:
                return
            key = normalize_evidence_key(name)
            if key not in items_map:
                items_map[key] = {"name": name, "events": []}
            items_map[key]["events"].append({
                "type": event_type,
                "entryId": entry["id"],
                "sceneId": scene["id"],
                "time": scene.get("time"),
                "location": scene.get("location"),
                "rawText": entry.get("text", ""),
            })

        for scene in ch["scenes"]:
            for entry in scene["entries"]:
                if entry.get("type") != "prop_event":
                    continue
                sub = entry.get("subtype")
                name = entry.get("evidenceName")
                if sub == "examine" and name:
                    record(name, "inventory", entry, scene)
                elif sub == "court_record_add" and name:
                    record(name, "added", entry, scene)
                elif sub == "court_record_update" and name:
                    record(name, "updated", entry, scene)
                elif sub == "present" and name:
                    record(name, "used", entry, scene)

        items = list(items_map.values())
        items.sort(key=lambda x: (x["events"][0].get("time") or "zzz", x["name"]))
        result.append({
            "chapterId": ch["id"],
            "chapterTitle": ch["title"],
            "items": items,
        })
    return result


def main():
    txt_files = sorted(ROOT.glob("*.txt"), key=file_sort_key)
    if not txt_files:
        raise SystemExit(f"No .txt files found in {ROOT}")

    chapters = []
    all_characters: set[str] = set()
    for idx, path in enumerate(txt_files):
        ch = parse_file(path, idx)
        chapters.append(ch)
        all_characters.update(ch["characters"])

    timeline = build_timeline(chapters)
    evidence_index = build_evidence_index(chapters)

    output = {
        "meta": {
            "generatedAt": datetime.now().isoformat(),
            "sourceFiles": [p.name for p in txt_files],
            "chapterCount": len(chapters),
            "characterCount": len(all_characters),
            "evidenceCount": sum(len(e["items"]) for e in evidence_index),
        },
        "characters": sorted(all_characters),
        "chapters": chapters,
        "timeline": timeline,
        "evidenceIndex": evidence_index,
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUTPUT, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    ev_count = sum(len(e["items"]) for e in evidence_index)
    print(f"Parsed {len(chapters)} chapters, {len(timeline)} timeline scenes")
    print(f"Characters: {len(all_characters)}, Evidence items: {ev_count}")
    print(f"Output: {OUTPUT}")


if __name__ == "__main__":
    main()
