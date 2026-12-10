---
title: 用 pi 构建生产级 Agent（九）：工程化上线——CI/CD、HTTPS 与密钥纪律
description: push 一次代码，一分钟内自动上线。GitHub Actions 流水线、nginx TLS 反代、密钥从密钥库到服务器只走管道——agent-symbiosis 公网上线的全记录，含四个真实填坑。
pubDate: 2026-12-11
tags: [pi, CI/CD, HTTPS, 密钥管理, 生产实践, 教学系列]
series: pi-production
seriesOrder: 9
draft: false
---

前面八章把系统做「对」了，这一章把它上「线」。目标形态一句话：**push 一次代码，一分钟内自动上线，全程不需要人碰服务器。** 系列到这里收尾，文末放九章全景回顾。

## 流水线：五个步骤

`.github/workflows/deploy.yml`，push 到 main 自动触发：

```
1. pnpm install → pnpm -r typecheck          # 类型不过,不部署
2. vite build                                # 前端构建
3. rsync 源码 + 构建产物 → 服务器 /opt/agent-symbiosis
4. 服务器 pnpm install --frozen-lockfile
   → systemctl restart agent-symbiosis       # systemd 守护,崩了自动拉起
5. 健康检查 curl /api/health                  # 失败即 job 失败,红了看得见
```

要点不在步骤本身，在**失败语义**：每一步失败都让整个 job 变红，健康检查是最后一道闸——部署完不健康，等于没部署。回滚也简单：`git revert` 再 push，让同一条流水线把旧版本送回去。

## 密钥纪律：三个存放点，一条管道

密钥管理是工程化最容易失守的地方。我们的规则：

| 密钥 | 存放点 | 流转方式 |
| --- | --- | --- |
| 部署 SSH 私钥 | GitHub Secrets（`DEPLOY_SSH_KEY`） | CI 用完即弃，不落 runners |
| 模型 API key | GitHub Secrets（`BIGMODEL_API_KEY`） | 源头是家族密钥库，`secret get glm-api-key \| gh secret set ...` 管道注入 |
| 服务器模型配置 | `/root/.pi/agent/models.json`（600 root-only） | **部署时由流水线生成**，不手工维护 |
| CF DNS token | 家族密钥库 | DNS 变更时管道取用 |

三条铁律：**密钥永不进仓库**（含「只是文档里贴一下」）；**永不进聊天记录**（流转用管道，`A | B` 两端拿值，中间无人看见）；**服务器上的落盘文件必须最小权限**（600 + root）。图省事把 key 写进 `.env` 提交一次，这个系统的安全叙事就全毁了。

## nginx TLS：两段式反代

应用只监听 `127.0.0.1:8000`，外网入口全部交给 nginx：

```nginx
server {
    listen 80;
    server_name symbiosis.hwj123hwj.asia;
    location ^~ /.well-known/acme-challenge/ { root /var/lib/cc4-acme; }
    location / { return 301 https://$host$request_uri; }
}
server {
    listen 443 ssl http2;
    server_name symbiosis.hwj123hwj.asia;
    ssl_certificate     /etc/letsencrypt/live/symbiosis.hwj123hwj.asia/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/symbiosis.hwj123hwj.asia/privkey.pem;
    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;      # SSE 对话流可能很长
        proxy_buffering off;          # SSE 直通,别缓冲
    }
}
```

两个容易翻车的细节：`proxy_buffering off`（否则 SSE 流被 nginx 攒着，前端「打字机」变成「憋大招」）；`proxy_read_timeout` 拉长（一次多块调度的对话可能超过默认 60s）。证书用 Let's Encrypt webroot 签发，续期交给系统定时器，全程无感。

DNS 记录在 Cloudflare（**灰云直连**——CF 的代理模式不支持非标端口的灵活反代，我们要自己终结 TLS）。

## 填坑实录（首次部署真实踩到的四个）

| 坑 | 症状 | 解法 |
| --- | --- | --- |
| Actions `steps.if` 不支持 `secrets` 上下文 | 工作流 0 秒失败、无 job | 判断先写 `$GITHUB_OUTPUT`,再用 outputs 判断 |
| pnpm workspace 的 bin 不在根 `.bin` | systemd 203/EXEC | ExecStart 指到子包 `.bin`,或 node 直调 `tsx/dist/cli.mjs` |
| Node 版本不够新 | 启动报 `globSync`/zstd 缺失 | 旁挂 Node 22.15+（undici 8 的硬要求），不动系统 Node |
| 自动化环境 PATH 不全 | 脚本报「命令找不到」 | 显式传完整 PATH,别赌运行环境 |

四条的共同教训：**部署脚本的每一行都要在目标环境上真实跑过一遍**，「应该没问题」的每一处都会在深夜找上门。

## 动手：把这套上线流程走一遍

仓库 [deploy/DEPLOY.md](https://github.com/nightgopher/agent-symbiosis/blob/main/deploy/DEPLOY.md) 是完整的手册：一次性初始化六步、密钥清单、日常运维命令、上面四个坑的详细解法。找个 2C4G 的机器，照着敲一遍——整个过程一到两个小时，做完你就拥有一个 push 即上线的 Agent 生产环境。

## 九章全景回顾

1. **为什么是 pi**：极简内核的生产哲学；
2. **部署地图**：五层架构、四个缺口；
3. **能力块**：TypeBox 契约、包装器统一鉴权审计事件；
4. **身份鉴权**：认证入口、授权工具、身份服务端，模型永不说「我是谁」；
5. **系统集成**：块是适配器，MCP 管共享，自定义工具管自家；
6. **记忆与并发**：台账外置，steer/followUp 不猜测；
7. **路由与成本**：难题给强模型，先度量再优化；
8. **验收评测**：断言结构不断言措辞，注入用例盯工具层；
9. **工程化上线**：push 即上线，密钥只走管道。

九章合起来回答了第一章的问题：从「一个下午能读完的内核」到「能进生产的系统」，中间的距离是可以被工程化的——而且不需要发明新框架，只需要把缺的几块一块块补上。

案例仓库 [agent-symbiosis](https://github.com/nightgopher/agent-symbiosis) 与线上系统会持续演进。欢迎 clone、部署、魔改——如果这套方法论帮你省了绕路的时间，一个 star 就是最好的鼓励。
