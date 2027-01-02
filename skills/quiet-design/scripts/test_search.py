import csv
import json
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
import search


# Curated regression examples, not a sample of production queries.
FEEDBACK = [
    ('shared', '产品官网首屏', 'G14'),
    ('shared', '官网怎么设计', 'G14'),
    ('shared', '产品截图怎么放', 'G15'),
    ('shared', '品牌色和主按钮', 'G16'),
    ('shared', '表格很乱，数字对不齐', 'G03'),
    ('shared', '高级一点', 'G11'),
    ('shared', '太像 AI 做的', 'G10'),
    ('shared', '不够精致', 'G11'),
    ('shared', '页面太花哨了', 'G10'),
    ('shared', '看不出重点', 'G09'),
    ('easyfleet', '对话搜索搜不到文档', 'E08'),
    ('easyfleet', '阅读页看着还是挺累的', 'E07'),
    ('easyfleet', '换了机器文件夹还在', 'E03'),
]


class CatalogTest(unittest.TestCase):
    def assert_ranking(self, examples):
        for project, query, expected in examples:
            with self.subTest(project=project, query=query):
                rows = search.search(query, project, 1)
                self.assertEqual([r['id'] for r in rows], [expected])

    def test_ranking(self):
        self.assert_ranking([
            ('easyfleet', '手机适配', 'E02'), ('easyfleet', '设备选择器', 'E03'),
            ('shared', '表格太挤了', 'G03'), ('Other', 'keyboard focus', 'G05'),
        ])

    def test_feedback(self):
        self.assert_ranking(FEEDBACK)
        self.assert_ranking([('unknown', '有点 ＡＩ 味', 'G10')])

    def test_partial_matches(self):
        rows = search.search('右边的列看不全', 'shared', 20)
        self.assertIn('列看不全', rows[0]['matched'])
        self.assertEqual(search.search('数据不全', 'shared', 4), [])

    def test_scope_and_recall(self):
        with search.TSV.open(encoding='utf-8') as f:
            for item in csv.DictReader(f, delimiter='\t'):
                for project in ('shared', 'easyfleet', 'unknown'):
                    hits = search.search(item['title'], project, 20)
                    self.assertTrue(all(r['project'] in (project, 'shared') for r in hits))
                    if item['project'] in (project, 'shared'):
                        self.assertIn(item['id'], [r['id'] for r in hits])

    def test_miss(self):
        for text in ('', '* " ()', 'noSuchWidgetXYZ', '设备选择器', 'AI', '不全'):
            self.assertEqual(search.search(text, 'shared', 4), [])

    def test_json(self):
        result = subprocess.check_output([sys.executable, search.__file__, '--project', 'EasyFleet',
                                          '主色和告警配色', '--limit', '1', '--json'], cwd=search.DATA)
        self.assertEqual([r['id'] for r in json.loads(result)], ['E04'])

    def test_brief(self):
        hits = search.search('有点乱', 'shared', 4)
        self.assertTrue({'G08', 'G09'}.issubset({r['id'] for r in hits}))
        query = '知识库阅读页看着累'
        rows = search.search(query, 'easyfleet', 4)
        self.assertEqual({r['kind'] for r in rows}, {'policy', 'case', 'idea'})
        result = subprocess.check_output([sys.executable, search.__file__, '--brief',
                                          '--project', 'easyfleet', query], encoding='utf-8')
        for r in rows:
            for field in ('id', 'check', 'source', 'revision', 'guidance'):
                self.assertIn(r[field], result)
            self.assertIn(search.KINDS[r['kind']], result)
        self.assertNotIn('docs/ui/reader', search.brief(search.search(query, 'shared', 4)))

    def test_rebuild(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            source = root / 'rules.tsv'
            db = root / 'ui.sqlite3'
            source.write_bytes(search.TSV.read_bytes())
            with patch.multiple(search, DATA=root, TSV=source, DB=db):
                before = search.search('配色', 'shared', 4)
                self.assertTrue(before)
                self.assertEqual(list(root.iterdir()), [source])
                search.build()
                self.assertEqual(search.search('配色', 'shared', 4), before)
                backup = db.read_bytes()
                with source.open('a', encoding='utf-8') as f:
                    f.write(source.read_text(encoding='utf-8').splitlines()[1] + '\n')
                with self.assertRaises(ValueError):
                    search.search('配色', 'shared', 1)
                with self.assertRaises(sqlite3.IntegrityError):
                    search.build()
                self.assertEqual(db.read_bytes(), backup)


if __name__ == '__main__':
    unittest.main()
