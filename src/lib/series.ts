/**
 * 博客系列专辑注册表。
 * 新增系列：在这里加一条定义，文章 frontmatter 写 series + seriesOrder 即可归入。
 */

export type SeriesChapter = {
  order: number;
  title: string;
  description: string;
};

export type SeriesDef = {
  id: string;
  title: string;
  subtitle: string;
  intro: string;
  badge?: string;
  accent?: 'gateway' | 'agent' | 'warm';
  ongoing?: boolean;
  repo?: { label: string; url: string };
  chapters: SeriesChapter[];
};

export const SERIES: Record<string, SeriesDef> = {
  'pi-production': {
    id: 'pi-production',
    title: '用 pi 构建生产级 Agent',
    subtitle: '九章全动手 · 每章锚定真实代码与线上系统',
    badge: '生产级 Agent',
    accent: 'gateway',
    intro:
      '我们造过自己的 Agent 轮子（EasyAgent，Go 全栈开源），也对比过六种主流架构。' +
      '这个系列换一个视角：拿 pi 这个 MIT 协议的极简内核当教材，把「生产级」缺的那几块一块块补上——' +
      '工具层契约、身份与鉴权、与既有系统集成、记忆与并发、模型路由与成本、验收评测、工程化交付。' +
      '九章全部动手：配套开源案例 agent-symbiosis 已部署在公网（中央智能体 + 可插拔能力块 + 审计 + CI/CD），' +
      '每章给出代码路径与可复现步骤，跟着敲一遍就是一遍部署。',
    repo: {
      label: 'nightgopher/agent-symbiosis',
      url: 'https://github.com/nightgopher/agent-symbiosis',
    },
    chapters: [
      {
        order: 1,
        title: '为什么是 pi：极简内核的生产哲学',
        description:
          '4 个内置工具、不到 1000 token 的系统提示词，一个下午能读完的 agent 内核，为什么反而是生产视角的好教材。已在六架构坐标系里给它定位。',
      },
      {
        order: 2,
        title: '从内核到生产还差什么：一张部署地图',
        description:
          '分层拆解 agent-symbiosis：入口认证 → 服务层会话 → 中央智能体 → 工具层 → 共用底座。四个缺口的完整清单、依赖关系与「哪些不需要自己写」。',
      },
      {
        order: 3,
        title: '动手：自定义工具 = 能力块',
        description:
          '用 registerTool + TypeBox 把一个业务分析块从零写出来：强类型入参、结构化出参、三类可区分错误，以及「数与观点分离」纪律。配套代码 apps/server/src/blocks/。',
      },
      {
        order: 4,
        title: '动手：身份不经过模型的工具层鉴权',
        description:
          '认证在入口、授权在工具、身份由服务端闭包绑定。亲手复现「部门长查别的部门被 PERMISSION_DENIED 拦截」的完整链路。配套代码 auth.ts + 角色矩阵。',
      },
      {
        order: 5,
        title: '动手：与生产系统集成',
        description:
          '能力块包装既有系统（数库 / 内部 API / 网关），MCP Server 与 registerProvider 的取舍，验证「块可增删而中央不改」的插件化承诺。',
      },
      {
        order: 6,
        title: '动手：记忆外置与并发语义',
        description:
          '把「承诺」写进对策台账而不是会话历史；steer / followUp / nextTurn 三种投递的取舍与现场演示。配套代码 ledger.ts + 台账读写工具。',
      },
      {
        order: 7,
        title: '模型路由与成本控制',
        description:
          '难题给强模型、简单任务给便宜模型：路由组、thinkingLevel、网关 fallback 与熔断。生产账单怎么算、怎么省、怎么不被单家供应商锁死。',
      },
      {
        order: 8,
        title: '上线验收与评测：别凭感觉说能用',
        description:
          '给 Agent 出一张验收清单：端到端对话断言、工具调用审计核对、越权与提示词注入的回归用例——评测数据说话，演示答辩才不虚。',
      },
      {
        order: 9,
        title: '工程化上线：CI/CD、HTTPS 与密钥纪律',
        description:
          'GitHub Actions 自动部署、nginx TLS 反代、密钥从密钥库到服务器只走管道不落盘——agent-symbiosis 公网上线的全记录，含填坑实录。',
      },
    ],
  },
  'easyagent-engineering': {
    id: 'easyagent-engineering',
    title: '从零构建 EasyAgent',
    subtitle: 'Go 全栈自研 Agent 内核、安全边界与真实工作流拆解',
    badge: 'EasyAgent 教程',
    accent: 'agent',
    ongoing: true,
    intro:
      '记录用 Go 从零打造开源个人 Agent 工作台 EasyAgent 的完整工程实践：' +
      '从最底层的工具调用循环与事件流，到提示注入防御、Skill 编写工艺、飞书低成本看门狗、跨设备 /handoff 接力，再到三层本地知识与独立记忆架构。' +
      '每篇都对应真实合入主线的代码与设计取舍，适合想亲手造一套可控 Agent 的开发者。',
    repo: {
      label: 'nightgopher/easyagent',
      url: 'https://github.com/nightgopher/easyagent',
    },
    chapters: [
      {
        order: 1,
        title: '用 Go 写一个 Agent 循环：对话、工具调用与事件流',
        description:
          '拆解 Agent 运行时最核心的循环结构：消息拼装、工具调用与流式事件分发，看懂一个最小可用的 Go Agent 内核。',
      },
      {
        order: 2,
        title: '提示注入与 Agent 安全边界：哪些检查真的挡得住',
        description:
          '逐项区分真正的安全边界与“只是提醒”，梳理工具审批、路径限制、危险命令识别与远程部署加固组合。',
      },
      {
        order: 3,
        title: '从零写一个 Agent 技能：拆解微信读书助手',
        description:
          '以微信读书助手为样本，拆解 SKILL.md 触发描述怎么写、few-shot 怎么给、踩坑如何沉淀成可复用规则。',
      },
      {
        order: 4,
        title: '「没事不叫醒 Agent」：飞书看门狗的省成本设计',
        description:
          '用廉价轮询补上飞书机器人长连接的私聊盲区，平时只做轻量 API 读，模型只在真有新消息时醒来一次。',
      },
      {
        order: 5,
        title: '跨设备写代码到一半怎么接力：/handoff 与本地代码包设计',
        description:
          '拆解定向交接单 + git bundle/patch 附件传输的两步设计，解决跨电脑续写时的上下文与未推送代码断层。',
      },
      {
        order: 6,
        title: 'Agent 知识库与独立记忆怎么管：三层本地知识架构',
        description:
          '拆解「本地只读知识来源 → Agent 独立记忆 → 人工整理晋升」三层模型，以及与 Quiet.md 的一键联动工作流。',
      },
    ],
  },
  'small-models': {
    id: 'small-models',
    title: '小模型训练与微调实战',
    subtitle: '从准备样本到部署推理，记录每一轮实验的取舍',
    badge: '机器学习',
    accent: 'agent',
    ongoing: true,
    intro:
      '小模型在哪些任务上够用？补哪些数据，才能减少最难发现的误判？' +
      '从一次文本分类器蒸馏开始，记录数据构造、微调、量化和评测的过程。每次实验都把准确率、推理速度和内存占用放在一起看。',
    chapters: [], // 按文章的 seriesOrder 自动生成目录
  },
  'godot-gamedev': {
    id: 'godot-gamedev',
    title: 'Godot 游戏开发实战',
    subtitle: '从零做一个个可玩的小游戏 · 拆解核心循环与手感',
    badge: '游戏开发',
    accent: 'warm',
    ongoing: true,
    intro:
      '边学 Godot 4 边做出真正能玩、能重开、有完整节奏的小游戏。' +
      '从第一款 45 秒生存游戏《萤火守夜》起步，一路沿着热身小游戏 → 幸存者玩法 → 原创原型推进，' +
      '每篇都把节点结构、核心脚本、手感调参和踩坑过程完整写下来，代码全部开源在 godot-lab。',
    repo: {
      label: 'nightgopher/godot-lab',
      url: 'https://github.com/nightgopher/godot-lab',
    },
    chapters: [
      {
        order: 1,
        title: 'Godot 入门（一）：用一盏灯做出 45 秒生存游戏《萤火守夜》',
        description:
          '从零搭建第一款 2D 生存小游戏：拆解角色走位、倒计时节奏、敌怪刷怪与升级循环，完整源码直接可跑。',
      },
    ],
  },
};
