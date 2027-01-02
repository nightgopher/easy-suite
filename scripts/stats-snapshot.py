#!/usr/bin/env python3
"""拉取 Analytics Engine 聚合数据，生成 stats-snapshot.json 快照。

用途：GitHub Actions 定时任务（deploy.yml 的 stats-snapshot job）每小时跑一次，
快照提交进仓库后随 Pages 部署上线——官网 /stats/ 页面在 dl 分发层不可达时
（大陆直连 Cloudflare 不稳）回退读取同源快照，看板永不白屏。

需要环境变量 CLOUDFLARE_API_TOKEN（Analytics Read 权限）与 AE_ACCOUNT_ID。
"""
import json
import os
import sys
import urllib.request

ACC = os.environ.get("AE_ACCOUNT_ID", "80b783d13428d5d24ff7e6c686bd1efa")
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "")
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "stats-snapshot.json")

QUERIES = {
    # 每日 × 资产 × UA 分类（拿天粒度，安装包/清单/真实下载口径在内存里拆）
    "dailyDlAsset": "SELECT toStartOfDay(timestamp) AS day, blob4 AS asset, blob10 AS uaClass, count() AS hits FROM easy_suite_dl WHERE blob1 = 'dl' GROUP BY day, asset, uaClass ORDER BY day LIMIT 10000",
    "dailyHeartbeats": "SELECT toStartOfDay(timestamp) AS day, count() AS hits FROM easy_suite_dl WHERE blob1 = 'upd' GROUP BY day ORDER BY day",
    "updManifests": "SELECT blob4 AS manifest, count() AS heartbeats FROM easy_suite_dl WHERE blob1 = 'upd' GROUP BY manifest ORDER BY heartbeats DESC LIMIT 100",
    "assets": "SELECT blob4 AS asset, blob6 AS country, blob5 AS channel, blob10 AS uaClass, count() AS hits FROM easy_suite_dl WHERE blob1 = 'dl' GROUP BY blob4, blob6, blob5, uaClass ORDER BY hits DESC LIMIT 30",
    "versions": "SELECT blob7 AS clientVer, count() AS heartbeats FROM easy_suite_dl WHERE blob1 = 'upd' AND blob7 != '' GROUP BY clientVer ORDER BY heartbeats DESC LIMIT 15",
    "heartbeats7d": "SELECT count() AS heartbeats7d FROM easy_suite_dl WHERE blob1 = 'upd' AND timestamp > NOW() - INTERVAL '7' DAY",
    # 技能市场安装意图（route=skill，官网复制安装命令信标；2027-01-02 起）
    "skillInstalls": "SELECT blob4 AS skill, count() AS hits FROM easy_suite_dl WHERE blob1 = 'skill' GROUP BY skill ORDER BY hits DESC LIMIT 60",
    "skillInstalls7d": "SELECT blob4 AS skill, count() AS hits FROM easy_suite_dl WHERE blob1 = 'skill' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY skill ORDER BY hits DESC LIMIT 60",
}
# 独立客户端去重（AE 无 uniq）：GROUP BY day, blob8 的返回行数 = 该日去重客户端数
DISTINCT_SQL = (
    "SELECT toStartOfDay(timestamp) AS day, blob8 AS ipHash, count() AS hits "
    "FROM easy_suite_dl WHERE blob1 = '{route}' AND blob8 != '' "
    "GROUP BY day, ipHash LIMIT 10000"
)

META_ASSETS = {"release.json", "checksums.txt"}


def platform_of(asset: str) -> str:
    """资产名 → 端（与 worker/src/index.ts 的 platformOf 对齐）"""
    import re
    if re.search(r"\.apk$|android", asset):
        return "Android"
    if re.search(r"darwin|\.dmg$", asset):
        return "macOS"
    if re.search(r"windows|\.exe$|\.msi$", asset):
        return "Windows"
    if re.search(r"linux|\.deb$|\.rpm$", asset):
        return "Linux"
    if asset in META_ASSETS:
        return "清单/校验"
    return "其他"


def manifest_platform(manifest: str) -> str:
    """心跳清单名 update-<os>-<arch>.json → 端（与 worker manifestPlatform 对齐）"""
    import re
    m = re.search(r"update-(\w+?)-(\w+)\.json$", manifest)
    if not m:
        return "其他"
    return {"darwin": "macOS", "windows": "Windows", "linux": "Linux", "android": "Android"}.get(m.group(1), "其他")


def query(sql: str):
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{ACC}/analytics_engine/sql",
        data=sql.encode(),
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "text/plain"},
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=30) as response:
                payload = json.loads(response.read().decode(), strict=False)
            return payload.get("data", [])
        except Exception as error:  # 网络抖动重试
            if attempt == 3:
                raise
            print(f"  查询失败（{str(error)[:60]}），重试 {attempt + 1}/3", file=sys.stderr)
            import time
            time.sleep(10)


def query_soft(sql: str):
    """去重查询失败不拖垮快照，降级为 None（前端显示 —）"""
    try:
        return query(sql)
    except Exception as error:
        print(f"  去重查询降级：{str(error)[:80]}", file=sys.stderr)
        return None


def distinct_clients(route: str):
    rows = query_soft(DISTINCT_SQL.format(route=route))
    if rows is None:
        return None
    by_day = {}
    for r in rows:
        by_day[str(r["day"])] = by_day.get(str(r["day"]), 0) + 1
    return {"by_day": dict(sorted(by_day.items())), "total": len(rows)}


def main():
    if not TOKEN:
        print("CLOUDFLARE_API_TOKEN 未设置", file=sys.stderr)
        sys.exit(1)
    result = {}
    daily_dl_asset = query(QUERIES["dailyDlAsset"])
    daily_upd = query(QUERIES["dailyHeartbeats"])
    # 按天汇总 + 拆口径；真实下载 = UA 分类为 script（安装脚本）/browser（浏览器）
    def is_installer(r):
        return str(r.get("asset", "")) not in META_ASSETS

    def is_human(r):
        return r.get("uaClass") in ("script", "browser")

    def rollup(rows, keep=lambda r: True):
        by_day = {}
        for r in rows:
            if not keep(r):
                continue
            day = str(r["day"])
            by_day[day] = by_day.get(day, 0) + int(r["hits"])
        return [{"day": d, "hits": h} for d, h in sorted(by_day.items())]

    result["dailyDownloads"] = rollup(daily_dl_asset)
    result["dailyInstalls"] = rollup(daily_dl_asset, is_installer)
    result["dailyHumanInstalls"] = rollup(daily_dl_asset, lambda r: is_installer(r) and is_human(r))
    result["dailyHeartbeats"] = [{"day": str(r["day"]), "hits": int(r["hits"])} for r in daily_upd]
    result["assets"] = [
        {"asset": r["asset"], "country": r["country"], "channel": r["channel"], "uaClass": str(r.get("uaClass", "")), "hits": int(r["hits"])}
        for r in query(QUERIES["assets"])
    ]

    # 按端汇总（与 worker fetchStats 口径一致）
    upd_manifests = query(QUERIES["updManifests"])
    plat = {}
    for r in daily_dl_asset:
        asset = str(r.get("asset", ""))
        slot = plat.setdefault(platform_of(asset), {"installs": 0, "humanInstalls": 0})
        hits = int(r["hits"])
        slot["installs"] += hits
        if asset not in META_ASSETS and r.get("uaClass") in ("script", "browser"):
            slot["humanInstalls"] += hits
    result["platforms"] = [
        {"platform": name, **slot}
        for name, slot in sorted(plat.items(), key=lambda kv: -kv[1]["installs"])
    ]
    hb = {}
    for r in upd_manifests:
        name = manifest_platform(str(r.get("manifest", "")))
        hb[name] = hb.get(name, 0) + int(r["heartbeats"])
    result["heartbeatPlatforms"] = [
        {"platform": name, "heartbeats": count}
        for name, count in sorted(hb.items(), key=lambda kv: -kv[1])
    ]
    versions = [
        {"clientVer": r["clientVer"], "heartbeats": int(r["heartbeats"])} for r in query(QUERIES["versions"])
    ]
    heartbeats = sum(x["hits"] for x in result["dailyHeartbeats"])
    unreported = max(0, heartbeats - sum(x["heartbeats"] for x in versions))
    if unreported > 0:
        versions.append({"clientVer": "", "heartbeats": unreported})  # 空串行 = 未上报，前端显示"未上报"
    result["versions"] = versions

    # 技能市场：复制安装命令 ≈ 安装意图；新数据集，软降级避免拖垮快照
    result["skillInstalls"] = query_soft(QUERIES["skillInstalls"]) or []
    result["skillInstalls7d"] = query_soft(QUERIES["skillInstalls7d"]) or []

    upd_clients = distinct_clients("upd")
    dl_clients = distinct_clients("dl")
    result["dailyClients"] = (
        [{"day": d, "clients": c} for d, c in upd_clients["by_day"].items()] if upd_clients else None
    )
    installs = sum(x["hits"] for x in result["dailyInstalls"])
    human_installs = sum(x["hits"] for x in result["dailyHumanInstalls"])
    downloads = sum(x["hits"] for x in result["dailyDownloads"])
    result["totals"] = {
        "installs": installs,
        "humanInstalls": human_installs,
        "metaHits": downloads - installs,
        "downloads": downloads,
        "heartbeats": heartbeats,
        "heartbeats7d": int((query(QUERIES["heartbeats7d"]) or [{"heartbeats7d": 0}])[0]["heartbeats7d"]),
        "uniqueClients": upd_clients["total"] if upd_clients else None,
        "uniqueDownloaders": dl_clients["total"] if dl_clients else None,
        "countries": len({a["country"] for a in result["assets"] if a["country"]}),
    }
    result["generatedAt"] = __import__("datetime").datetime.now(__import__("datetime").timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    with open(OUT, "w") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=1)
    print(f"快照已写入 {OUT}（installs={installs} downloads={downloads} heartbeats={heartbeats} uniqueClients={result['totals']['uniqueClients']}）")


if __name__ == "__main__":
    main()
