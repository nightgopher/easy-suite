---
title: Godot 入门（一）用一盏灯做出 45 秒生存游戏《萤火守夜》
description: 下载能直接运行的 Godot 4.8 工程，带小兔躲开夜灵。动手改移动速度、亮灯节奏和升级规则，再给游戏加一个提前获胜的条件。
pubDate: 2026-12-12
tags: [Godot, GDScript, 游戏开发, 入门教程]
series: godot-gamedev
seriesOrder: 1
---

做这个小游戏时，我碰到的第一个设计问题是，小兔站着不动，居然也能赢。

小兔提着一盏灯，每隔 1.6 秒，灯会自动驱散附近的夜灵。驱散够 5 只就能升级。最初每次选「扩大灯光」，半径就增加 32 像素。连续选几次，夜灵刚靠近就被照没了。后来我把 32 改成了 18，又在地上加了一圈亮点。现在你能一眼看出，**哪几只夜灵已经进了圈，哪几只还要再引一下**。

![游戏实机截图，兔子周围的金色光圈刚刚驱散了三只夜灵](https://hwj123hwj.asia/screenshots/godot-01-play.png)

这一篇用这盏灯学 Godot。先玩一局，再改三处数字，最后亲手加一条规则，让小兔能提前迎来天亮。

## 先跑起来

用的是 **Godot 4.8 标准版和 GDScript**。小兔、夜灵和森林都是用代码画的，解压后就能用，无需另找素材。

1. [下载本篇配套工程 ZIP](https://github.com/nightgopher/godot-lab/archive/2aeae278bcb1a133da33d476cf131ee418da13c1.zip)，解压。也可以直接[在线读这一版源码](https://github.com/nightgopher/godot-lab/tree/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor)。
2. 打开 Godot 项目管理器，点「导入」，选中解压目录里的 `games/01-survivor/project.godot`。以后仓库里会有很多款游戏，每款都有自己的项目文件。
3. 等导入完成，按 **F5** 运行主场景。在标题页按空格或点击「开始守夜」。

第一局试着只看小兔身边的两个圈。**小圈**是蓄能进度，快转满时就要亮灯了。**大圈**是范围，亮灯那一刻，圈内的夜灵才会被驱散。用 WASD 或方向键移动，别直接撞上去。

起手有 3 点生命。每次碰到夜灵损失 1 点，之后有 1.2 秒保护时间。撑过 45 秒获胜。Esc 暂停，结算后按 R 回标题页。

> 先记住一个调试习惯。每次只改一处，用 F8 停止运行，保存脚本，再按 F5。看完变化就把数值改回去，下一次实验就知道是谁起了作用。

## 打开场景树，先认四个地方

在编辑器左下角「文件系统」里双击 `scenes/main.tscn`。左上角的场景树里可以看到这些节点。

```text
Main
├── Clearing     林间背景
├── Spirits      运行时装进一只只夜灵
├── Pulse        亮灯时扩散的金色圆环
├── Player       小兔
├── SpawnTimer   定时生成夜灵
├── LightTimer   定时亮灯
└── HUD          状态栏和菜单
```

先找到 Player、Spirits、LightTimer 和 HUD。点节点旁边的脚本图标，就能打开它的代码。LightTimer 没有脚本，点它以后看右侧检查器里的 **Wait Time**。

有个很适合新手做的观察。编辑时，Spirits 下面空空的。按 F5 运行，再切回编辑器，在场景树上方选「远程」（Remote），展开 Spirits。即使还停在标题页，你也能看到 6 个子节点。它们是 [main.gd 的 _ready()](https://github.com/nightgopher/godot-lab/blob/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor/scripts/main.gd#L18-L32) 在开场时创建的。回到「本地」（Local）再继续修改。

## 实验一，让小兔跑慢一点

打开 [player.gd](https://github.com/nightgopher/godot-lab/blob/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor/scripts/player.gd#L10-L20)，在 `_physics_process(delta)` 里找到这两行。

```gdscript
position += direction.limit_length() * 225.0 * delta
position = position.clamp(Vector2(36, 96), Vector2(924, 508))
```

把 `225.0` 改成 `120.0`，按住方向键 → 跑一段。再按住 → 和 ↓，斜着跑一段。

- `direction` 表示方向。向右是水平分量为正，向下是竖直分量为正。
- `limit_length()` 把向量长度限制在 1 以内。这样同时按 D 和 S，斜跑也不会比直跑快。
- `delta` 是这次物理更新经过的秒数。按每秒 60 次更新算，原来一步走 3.75 像素，改完一步走 2 像素。
- `clamp()` 把小兔限制在矩形里。顶部特意留出 96 像素，避免耳朵钻进状态栏。

**检查一下**，一直向左走，小兔应该停在屏幕边缘。恢复 `225.0` 后再做下一步。

## 实验二，让灯每隔 0.8 秒亮一次

选中场景树里的 LightTimer，在检查器把 Wait Time 从 `1.6` 改成 `0.8`，保存场景。你会发现小圈转得更快了。为什么改一个值，光效和驱散频率都跟着变？

在 [main.gd](https://github.com/nightgopher/godot-lab/blob/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor/scripts/main.gd#L18-L25) 里，两个计时器到点后，各自通知一个函数。

```gdscript
$SpawnTimer.timeout.connect(spawn_spirit)
$LightTimer.timeout.connect(flash)
```

`$LightTimer` 从当前节点找到名为 LightTimer 的子节点。`timeout` 是它发出的信号，`connect(flash)` 指定到点后要调用的函数。这里写函数名 `flash`，写成 `flash()` 就会当场执行它。

小圈的进度也取自同一个计时器。

```gdscript
player.charge = 1.0 - $LightTimer.time_left / $LightTimer.wait_time
```

假设总间隔是 0.8 秒，还剩 0.2 秒，进度就是 75%。把 Wait Time 恢复成 `1.6`，小圈自然也跟着恢复。

### 到底哪一刻算照到了？

看 [flash() 的完整实现](https://github.com/nightgopher/godot-lab/blob/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor/scripts/main.gd#L77-L90)，先盯住循环里的几行。

```gdscript
for spirit in $Spirits.get_children():
    if not spirit.is_queued_for_deletion() and player.position.distance_to(spirit.position) <= radius:
        $Pulse.spark(spirit.position)
        spirit.queue_free()
        score += 1
        xp += 1
```

亮灯时，程序检查小兔和每只夜灵中心点之间的距离。初始半径是 126 像素，距离 125 的算，127 的就漏过去了。判定在这一刻完成。你随后看到的扩散圆环是动画，追着圆环跑进来的夜灵要等下一次。

`queue_free()` 让节点排队删除。同一帧里，夜灵有可能刚碰到小兔，已经排在删除队列里了。先检查一下，能避免它又被计成一次驱散。

## 实验三，把第一次升级提前到 1 分

在 `scripts/main.gd` 顶部把 `var goal := 5` 改成 `var goal := 1`。这样只要第一次照到夜灵，就能马上看到选择界面。

![升级界面，按数字键选择扩大半径、缩短间隔或增加生命](https://hwj123hwj.asia/screenshots/godot-01-upgrade.png)

试着停在这里等 5 秒。倒计时停住了，夜灵也不再追过来，但按钮仍能点。这里有两个配合工作的设置。

1. [hud.gd](https://github.com/nightgopher/godot-lab/blob/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor/scripts/hud.gd) 里的 `heading()` 执行 `get_tree().paused = true`，暂停游戏。
2. 选中 HUD 节点，在检查器里展开「处理」（Process），看模式（Mode），你会看到它设成了 **Always**。这样暂停时，菜单仍能处理输入。

按 1，沿着这条调用路线找一遍。键盘和按钮最后都会进入 `select(0)`，界面发出信号，主场景收到信号后增加半径。

```gdscript
# hud.gd
func select(index: int):
    upgraded.emit(index)
    resume()
```

```gdscript
# main.gd 的 _ready() 中已经连接了这个信号
hud.upgraded.connect(upgrade)
```

打开 [upgrade()](https://github.com/nightgopher/godot-lab/blob/2aeae278bcb1a133da33d476cf131ee418da13c1/games/01-survivor/scripts/main.gd#L93-L101)，你就能看到开头说的那行 `radius += 18`。选完以后，地上的点圈会从 126 像素扩大到 144 像素。实验结束，记得把 `goal` 改回 5。

## 自己加一条规则，驱散 30 只就提前天亮

现在来做一个没有写进下载版的小改动。找到 `main.gd` 的 `flash()`。在循环结束后、原来的 `if xp >= goal:` **之前**，插入下面四行，第一行和经验判断对齐。Godot 脚本默认用 Tab 缩进，粘贴时保持和原文件一致。

```gdscript
if score >= 30:
    refresh_stats()
    hud.finish(true, score)
    return
```

这里藏着两个容易踩的小坑。

- 一次亮灯可能从 29 分直接跳到 32 分，所以要用 `>=`。
- 同一束灯光可能恰好让你既通关又升级。`return` 会结束本次 `flash()`，防止升级菜单盖住胜利界面。

**怎样知道自己写对了？** 先把 30 临时改成 5，保留第一次升级也要 5 点经验。达到 5 分时应该直接显示「天亮了！」，倒计时还有剩余，也没有弹出三选一。按 R 再开一局，分数应该回到 0。验证完再把目标改回 30。

下一次想练塔防，可以把小兔固定在一个位置，让夜灵从右向左走。你已经有计时器、范围判断和计分了。只要再加一个「是否在同一行」的判断，就有了第一道只照亮本行的灯。
