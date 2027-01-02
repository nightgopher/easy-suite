"""Query Quiet Design offline with Python 3.9+ and SQLite FTS5."""
import argparse
from contextlib import closing, contextmanager
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
import tempfile
import unicodedata

DATA = Path(__file__).resolve().parents[1] / 'assets'
DB = DATA / 'ui.sqlite3'
TSV = DATA / 'rules.tsv'
FIELDS = 'id project kind title keywords guidance check source revision'.split()
KINDS = {'policy': '项目约定', 'pattern': '实现参考', 'case': '历史案例', 'idea': '通用建议'}


def normalize(text):
    return unicodedata.normalize('NFKC', text).casefold()


def tokens(text):
    result = []
    for part in re.findall(r'[a-z0-9]+|[㐀-鿿]+', normalize(text)):
        if part.isascii():
            result.append(part)
        else:
            result.extend(part[i:i+2] for i in range(len(part)-1))
    return list(dict.fromkeys(result))


def populate(con, data):
    con.execute('CREATE TABLE meta (digest TEXT)')
    con.execute('INSERT INTO meta VALUES (?)', (hashlib.sha256(data).hexdigest(),))
    con.execute('''CREATE TABLE rules (id TEXT PRIMARY KEY, project TEXT, kind TEXT,
                   title TEXT, keywords TEXT, guidance TEXT, "check" TEXT, source TEXT, revision TEXT)''')
    con.execute('CREATE VIRTUAL TABLE idx USING fts5(tags, title)')
    reader = csv.DictReader(io.StringIO(data.decode('utf-8')), delimiter='\t')
    if reader.fieldnames != FIELDS:
        raise ValueError('Unexpected TSV columns')
    count = 0
    for row in reader:
        if None in row or not all((v or '').strip() for v in row.values()):
            raise ValueError(f'Incomplete record at line {reader.line_num}')
        if row['kind'] not in KINDS or (row['project'] == 'shared') != (row['kind'] == 'idea'):
            raise ValueError(f'Invalid scope at line {reader.line_num}')
        if not re.fullmatch('[a-z0-9-]+', row['project']):
            raise ValueError(f'Invalid project at line {reader.line_num}')
        rid = con.execute('INSERT INTO rules VALUES (?,?,?,?,?,?,?,?,?)',
                          [row[k] for k in FIELDS]).lastrowid
        fields = [' '.join(tokens(row[k])) for k in ('keywords', 'title')]
        con.execute('INSERT INTO idx(rowid,tags,title) VALUES (?,?,?)', [rid, *fields])
        count += 1
    if not count:
        raise ValueError('Empty catalog')
    con.commit()
    return count


def build():
    with tempfile.TemporaryDirectory(dir=DATA) as tmp:
        path = Path(tmp) / DB.name
        with closing(sqlite3.connect(path)) as con:
            count = populate(con, TSV.read_bytes())
        path.replace(DB)
    print(f'{count} records')


@contextmanager
def catalog():
    # Text-only skill imports and read-only installations need no writable cache.
    data = TSV.read_bytes()
    if DB.exists():
        with closing(sqlite3.connect(DB.as_uri() + '?mode=ro', uri=True)) as con:
            if con.execute('SELECT digest FROM meta').fetchone()[0] != hashlib.sha256(data).hexdigest():
                raise ValueError('数据已变更，请用 --build 重建索引')
            yield con
    else:
        with closing(sqlite3.connect(':memory:')) as con:
            populate(con, data)
            yield con


def evidence(row, query, terms):
    # A shared bigram such as 不全 in 数据不全 and 列看不全 is weak evidence.
    # Require a complete keyword or a match in the short title.
    title = normalize(row['title'])
    if title in query:
        return [title]
    matched = []
    for word in normalize(row['keywords']).split():
        if word.isascii():
            if word in terms:
                matched.append(word)
        elif len(word) >= 2 and word in query:
            matched.append(word)
    if not matched and len(query) >= 2 and query in title:
        return [query]
    return [word for word in matched if not any(word != other and word in other for other in matched)]


def search(query, project, limit):
    terms = tokens(query)
    if not terms:
        return []
    if len(terms) > 128:
        raise ValueError('请缩短为页面名、组件和问题关键词')
    # Preserve English word boundaries while tolerating spaces in “像 AI 做的”.
    compact = re.sub(r'(?<=[㐀-鿿])\s+|\s+(?=[㐀-鿿])', '', normalize(query))
    with catalog() as con:
        con.row_factory = sqlite3.Row
        sql = """SELECT r.* FROM idx JOIN rules r ON r.rowid=idx.rowid
                 WHERE idx MATCH ? AND r.project IN (?, 'shared')
                 ORDER BY bm25(idx, 6, 4) * CASE WHEN r.project='shared' THEN 1 ELSE 1.6 END, r.id"""
        match = ' OR '.join('"' + t + '"' for t in terms)
        result = []
        for row in con.execute(sql, (match, project.strip().casefold())):
            matched = evidence(row, compact, terms)
            if matched:
                result.append(dict(row, matched=matched))
                if len(result) == limit:
                    break
        return result


def brief(rows):
    if not rows:
        return '未命中，请补充页面名、组件或具体操作。'
    lines = ['## 设计建议（待验证）']
    for kind, label in KINDS.items():
        group = [r for r in rows if r['kind'] == kind]
        if group:
            lines.extend(['', '### ' + label])
        for r in group:
            lines.extend(['', f"**{r['title']}** · {r['id']} · {r['project']}",
                          '', r['guidance'], '', '- 建议验证　' + r['check'],
                          f"- 依据　`{r['source']}` @ `{r['revision']}` · 命中「{'、'.join(r['matched'])}」"])
    return '\n'.join(lines)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('query', nargs='?')
    p.add_argument('--project', default='shared', help='easyfleet / shared')
    p.add_argument('--limit', type=int, default=4)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument('--json', action='store_true')
    mode.add_argument('--brief', action='store_true', help='按依据类型生成 Markdown 设计建议')
    mode.add_argument('--build', action='store_true', help='从规则表生成可选的本地数据库')
    a = p.parse_args()
    try:
        if a.build:
            if a.query:
                p.error('请分开执行重建和搜索')
            return build()
        if not a.query or not 1 <= a.limit <= 20:
            p.error('请提供查询词，数量范围为 1 到 20')
        rows = search(a.query, a.project, a.limit)
    except (ValueError, sqlite3.Error, OSError) as exc:
        p.error(str(exc))
    if a.json:
        return print(json.dumps(rows, ensure_ascii=False, indent=2))
    if a.brief or not rows:
        return print(brief(rows))
    for row in rows:
        print(f"[{row['id']} · {row['project']} · {KINDS[row['kind']]}] {row['title']}")
        print(row['guidance'])
        print('验收建议  ' + row['check'])
        print(f"来源  {row['source']} @ {row['revision']}\n")


if __name__ == '__main__':
    main()
