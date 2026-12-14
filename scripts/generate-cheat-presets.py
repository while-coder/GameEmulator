#!/usr/bin/env python3
"""Generate new per-ROM presets from a pinned Libretro checkout and local ROMs."""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unicodedata


ROOT = Path(__file__).resolve().parent.parent
PLATFORMS = {
    'nes': 'Nintendo - Nintendo Entertainment System',
    'gb': 'Nintendo - Game Boy',
    'gbc': 'Nintendo - Game Boy Color',
    'gba': 'Nintendo - Game Boy Advance',
    'sfc': 'Nintendo - Super Nintendo Entertainment System',
}
CATALOG_DIRS = {'nes': 'nes', 'gb': 'gba', 'gbc': 'gba', 'gba': 'gba', 'sfc': 'sfc'}
CODE_FORMATS = {
    'nes': re.compile(r'(?:[APZLGITYEOXUKSVN]{6}(?:[APZLGITYEOXUKSVN]{2})?|[0-9A-F]{4}(?:\?[0-9A-F]{2})?:[0-9A-F]{2})'),
    'gb': re.compile(r'(?:[0-9A-F]{3}-[0-9A-F]{3}(?:-[0-9A-F]{3})?|01[0-9A-F]{6})'),
    'sfc': re.compile(r'(?:[0-9A-F]{4}-[0-9A-F]{4}|[0-9A-F]{6}:?[0-9A-F]{2})'),
}
CODE_SUFFIX = re.compile(
    r'\s*\((?:game\s*genie|game\s*shark|(?:pro\s+)?action replay|code\s*breaker|'
    r'gold finger|par|raw|diff|retroarch)\)$', re.I,
)
LANGUAGES = r'(?:en|ja|fr|de|es|it|nl|pt|ko|zh|sv|no|da|fi|pl|ru|cs|hu)'
LANGUAGE_TAG = re.compile(rf'\s*\((?:{LANGUAGES},\s*)+{LANGUAGES}\)')
REGIONS = {'u': 'usa', 'e': 'europe', 'j': 'japan', 'ue': 'usa, europe'}
MAX_PRESETS = 10
MAX_LINES = 8

# Keep the original effect and its scope when translating a database description.
EFFECTS = [
    ('infinite-lives', '无限生命', r'(?:start with )?(?:infinite|unlimited|unlim)\.? lives|never lose lives'),
    ('invincible', '无敌', r'(?:(?:always|totally|infinite) )?(?:invincible|invincibility|invulnerable|invulnerability)'),
    ('health', '体力不减', r'(?:infinite|unlimited|unlim)\.? (?:health|energy|hp|hit points)'),
    ('health', '体力最大', r'(?:max(?:imum)?|full) (?:health|energy|hp|hit points)'),
    ('time', '时间不减', r'(?:infinite|unlimited) time|(?:stop|freeze) (?:the )?timer|time never decreases'),
    ('ammo', '弹药不减', r'(?:infinite|unlimited) (?:ammo|bullets|ammunition)'),
    ('bombs', '炸弹不减', r'(?:infinite|unlimited) (?:bombs|grenades)'),
    ('missiles', '导弹不减', r'(?:infinite|unlimited) (?:super )?missiles'),
    ('items', '道具不减', r'(?:infinite|unlimited) items'),
    ('magic', '魔法不减', r'(?:infinite|unlimited) (?:magic(?: power)?|mp|mana)'),
    ('money', '金钱不减', r'(?:infinite|unlimited) (?:money|cash|gold|rupees|gp)'),
    ('money', '金钱最大', r'max(?:imum)? (?:money|cash|gold|rupees|gp)|(?:money|cash|gold|rupees|gp) max'),
    ('coins', '金币不减', r'(?:infinite|unlimited) coins'),
    ('rings', '戒指不减', r'(?:infinite|unlimited) rings'),
    ('continues', '无限续关', r'(?:infinite|unlimited) continues'),
    ('one-hit', '一击击败敌人', r'(?:one|1)[- ]hit kills(?: on enemies)?|kill enemies (?:in|with) (?:one|1) hit'),
    ('no-enemies', '移除敌人', r'no enemies'),
    ('no-encounters', '关闭随机遇敌', r'no random (?:enemy )?(?:battles?|encounters?)'),
    ('walk-through-walls', '穿墙', r'walk (?:through|thru) walls'),
    ('walk-on-water', '水上行走', r'(?:can )?walk on water'),
    ('higher-jump', '跳得更高', r'(?:super|higher|high|extra high) jump(?:s|ing)?|jump (?:much )?higher'),
    ('double-jump', '二段跳', r'double jump'),
    ('jump-in-air', '空中跳跃', r'(?:infinite jumps|jump in (?:midair|mid-air|the air))'),
    ('fast-run', '快速奔跑', r'(?:super|fast|faster) run(?:ning)?|run faster'),
    ('keep-weapon', '阵亡保留武器', r'keep weapons? after (?:dying|death|losing a life)'),
    ('keep-powerup', '受击保留能力', r"(?:don't lose|keep) power[- ]?ups when hit"),
    ('all-weapons', '全部武器', r'(?:have|get|unlock|start with) all weapons'),
    ('all-levels', '解锁全部关卡', r'(?:unlock|open) all (?:levels|stages)'),
    ('never-fall', '掉落不致死', r"(?:don't|do not|never) die (?:if|when|from) falling(?: (?:into|in) (?:a |the )?pit)?"),
    ('max-exp', '经验值最大', r'max(?:imum)? (?:experience|exp)'),
    ('quick-level-up', '快速升级', r'quick level up'),
    ('infinite-fuel', '燃料不减', r'(?:infinite|unlimited) fuel'),
    ('infinite-balls', '球数不减', r'(?:infinite|unlimited) balls'),
    ('infinite-turbos', '加速次数不减', r'(?:infinite|unlimited) turbos?'),
    ('item-usage', '使用道具时数量不减', r'infinite item usage'),
    ('no-fatigue', '不会疲劳', r'never get tired'),
    ('unlimited-watering', '浇水用水不减', r'never run out of water'),
    ('active-pokemon-hp', '出战宝可梦体力不减', r'infinite hp-? ?active pok[eé]mon'),
    ('pause-board', '暂停时显示棋盘', r"keep stack displayed while paused|screen doesn't blank in pause mode"),
    ('disable-auto-descend', '方块停止自动下落', r"disable auto descend|pieces don't fall"),
    ('straight-pieces', '只出现直条方块', r'always get straight pieces'),
    ('stop-ceiling', '天花板停止下降', r'stop ceiling'),
    ('all-action-rounds', '开放全部 99 个动作模式回合', r'all 99 action rounds available without the secret code'),
]


def title_key(value, cheat_file=False):
    value = unicodedata.normalize('NFKC', value).strip().replace('’', "'")
    value = re.sub(r'\s*\[!\]$', '', value)
    if cheat_file:
        while (stem := CODE_SUFFIX.sub('', value)) != value:
            value = stem
    value = re.sub(r'\((U|E|J|UE)\)', lambda match: '(' + REGIONS[match[1].lower()] + ')', value, flags=re.I)
    return ' '.join(value.casefold().split())


def read_dat(path):
    by_digest = defaultdict(set)
    text = path.read_text(encoding='utf-8-sig')
    for entry in re.findall(r'^game\s*\(\s*\n(.*?)^\)', text, flags=re.M | re.S):
        name = re.search(r'^\s*name "([^"]+)"', entry, flags=re.M)
        if not name:
            continue
        for file_name, size, digest in re.findall(r'^\s*rom\s*\(\s*name "([^"]+)" size (\d+) [^\n]*?\bsha1 ([0-9A-Fa-f]{40})\b', entry, flags=re.M):
            by_digest[(int(size), digest.lower())].add((name[1], Path(file_name).stem))
    return by_digest


def release_for(data, platform, dat):
    matches = dat.get((len(data), hashlib.sha1(data).hexdigest()))
    if not matches and platform == 'nes' and len(data) > 16 and data[:4] == b'NES\x1a' and not (data[6] & 4):
        payload = data[16:]
        matches = dat.get((len(payload), hashlib.sha1(payload).hexdigest()))
    if not matches and platform == 'sfc' and len(data) % 1024 == 512:
        payload = data[512:]
        matches = dat.get((len(payload), hashlib.sha1(payload).hexdigest()))
    return next(iter(matches)) if matches and len(matches) == 1 else None


def read_cheat_file(path):
    rows = defaultdict(dict)
    text = path.read_text(encoding='utf-8-sig', errors='replace')
    for index, field, value in re.findall(r'^\s*cheat(\d+)_(desc|code|handler)\s*=\s*([^\r\n]+)', text, flags=re.M):
        rows[int(index)][field] = value.strip().strip('"')
    return rows.values()


def code_lines(platform, value):
    parts = re.split(r'[+,;\s]+', value.strip().upper())
    if platform != 'gba':
        pattern = CODE_FORMATS['gb' if platform == 'gbc' else platform]
        return parts if len(parts) <= MAX_LINES and all(pattern.fullmatch(part) for part in parts) else []

    lines = []
    index = 0
    while index < len(parts):
        part = parts[index]
        index += 1
        if len(part) == 8 and index < len(parts) and len(parts[index]) in (4, 8):
            part += parts[index]
            index += 1
        if not re.fullmatch(r'[0-9A-F]{12}(?:[0-9A-F]{4})?', part):
            return []
        lines.append(f'{part[:8]} {part[8:]}')
    return lines if len(lines) <= MAX_LINES else []


def effect_for(description):
    text = ' '.join(description.strip(' .').casefold().split())
    scope = scope_label = ''
    for matcher, suffix, label in [
        (r'\s*\(side[- ]view levels\)$', '-side', '（横版关卡）'),
        (r'\s*\(top[- ]view levels\)$', '-top', '（俯视关卡）'),
        (r'\s+-\s+both players$', '-both', '（玩家 1 和 2）'),
        (r'^(?:p1|player 1)\s+|\s+(?:\(p1\)|p1|\(player 1\)|player 1)$', '-p1', '（玩家 1）'),
        (r'^(?:p2|player 2)\s+|\s+(?:\(p2\)|p2|\(player 2\)|player 2)$', '-p2', '（玩家 2）'),
    ]:
        stripped = re.sub(matcher, '', text)
        if stripped != text:
            scope = suffix
            scope_label = label
            text = stripped
            break
    for priority, (identifier, title, matcher) in enumerate(EFFECTS):
        if re.fullmatch(matcher, text):
            return identifier + scope, title + scope_label, priority
    lives = re.fullmatch(r'(?:(?:p1 and p2|both players) )?start with (\d{1,2}) lives(?: \(both players\))?', text)
    if lives:
        return 'starting-lives' + scope, f'起始生命数（{lives[1]} 条）' + scope_label, 1
    return None


def options_for(platform, files, database):
    selected = {}
    for source in sorted(files):
        rows = read_cheat_file(source)
        if platform == 'gba' and any(re.search(
            r'^(?:enable|master) code.*must be on', row.get('desc', ''), re.I,
        ) for row in rows):
            continue
        for row in rows:
            if row.get('handler', '0') != '0' or not row.get('code'):
                continue
            effect = effect_for(row.get('desc', ''))
            if not effect:
                continue
            codes = code_lines(platform, row['code'])
            if not codes:
                continue
            identifier, title, priority = effect
            candidate = (priority, len(codes), codes, title, source.relative_to(database).as_posix())
            if identifier not in selected or candidate < selected[identifier]:
                selected[identifier] = candidate
    picks = []
    seen_codes = set()
    for identifier, (_, _, codes, title, source) in sorted(selected.items(), key=lambda entry: entry[1]):
        if identifier.endswith(('-side', '-top')) and identifier.rsplit('-', 1)[0] in selected:
            continue
        if tuple(codes) in seen_codes:
            continue
        seen_codes.add(tuple(codes))
        preset = {
            'id': identifier, 'label': title,
            'choices': [{'id': '', 'label': '关闭', 'codes': []}, {'id': 'on', 'label': '开启', 'codes': codes}],
        }
        if identifier.startswith('starting-lives'):
            preset['hint'] = '开始新游戏时生效。'
        picks.append((preset, source))
    return picks[:MAX_PRESETS]


def load_catalogs(directory):
    catalogs = {}
    for catalog in set(CATALOG_DIRS.values()):
        entries = json.loads((directory / f'{catalog}.json').read_text())['games']
        catalogs[catalog] = {entry['sha256'].lower(): entry for entry in entries}
    return catalogs


def output_path(directory, platform, release, hashes):
    slug = re.sub(r'[^a-z0-9]+', '-', release.casefold()).strip('-')[:100] or 'rom'
    path = directory / platform / f'{slug}.json'
    if path.exists():
        path = path.with_stem(f'{slug}-{min(hashes)[:8]}')
    return path


def write_config(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, temporary = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
        os.link(temporary, path)  # Publish the whole file without overwriting an existing config.
    finally:
        os.unlink(temporary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('catalogs', type=Path, help='Directory containing nes.json, gba.json and sfc.json')
    parser.add_argument('--rom-root', type=Path, default=ROOT / 'games')
    parser.add_argument('--output', type=Path, default=ROOT / 'packages/shared/cheat-presets')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    revision = subprocess.check_output(['git', '-C', str(args.database), 'rev-parse', 'HEAD'], text=True).strip()
    catalogs = load_catalogs(args.catalogs)
    existing = set()
    for config in args.output.glob('*/*.json'):
        existing.update(json.loads(config.read_text(encoding='utf-8'))['roms'])
    print(f'Libretro {revision}')
    for platform, directory in PLATFORMS.items():
        dat = read_dat(args.database / 'metadat' / 'no-intro' / f'{directory}.dat')
        language_aliases = defaultdict(set)
        for releases in dat.values():
            for _, stem in releases:
                key = title_key(stem)
                language_aliases[LANGUAGE_TAG.sub('', key)].add(key)
        cheat_files = defaultdict(set)
        for path in (args.database / 'cht' / directory).rglob('*.cht'):
            cheat_files[title_key(path.stem, cheat_file=True)].add(path)

        groups = defaultdict(set)
        counts = Counter()
        family = CATALOG_DIRS[platform]
        extensions = {'.sfc', '.smc'} if platform == 'sfc' else {f'.{platform}'}
        seen_hashes = set()
        for rom in sorted((args.rom_root / family / 'roms').iterdir()):
            if rom.suffix.lower() not in extensions or not rom.is_file():
                continue
            data = rom.read_bytes()
            digest = hashlib.sha256(data).hexdigest()
            if digest not in catalogs[family] or digest in seen_hashes:
                continue
            seen_hashes.add(digest)
            counts['catalog_roms'] += 1
            if digest in existing:
                counts['existing'] += 1
                continue
            release = release_for(data, platform, dat)
            if release:
                counts['identified'] += 1
                groups[release].add(digest)

        for (name, stem), hashes in sorted(groups.items()):
            key = title_key(stem)
            files = cheat_files[key] or cheat_files[title_key(name)]
            alias = LANGUAGE_TAG.sub('', key)
            if not files and alias != key and language_aliases[alias] == {key}:
                files = cheat_files[alias]
            if not files:
                continue
            counts['cheat_file_matches'] += len(hashes)
            picks = options_for(platform, files, args.database)
            if not picks:
                continue
            data = {
                'title': name, 'roms': sorted(hashes), 'libretroRevision': revision,
                'sources': sorted({path for _, path in picks}),
                'presets': [preset for preset, _ in picks],
            }
            output = output_path(args.output, platform, name, hashes)
            if not args.dry_run:
                write_config(output, data)
            counts['new_roms'] += len(hashes)
            counts['new_files'] += 1
            counts['options'] += len(picks)
        print(platform, dict(counts))


if __name__ == '__main__':
    main()
