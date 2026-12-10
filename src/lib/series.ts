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
  repo?: { label: string; url: string };
  chapters: SeriesChapter[];
};

export const SERIES: Record<string, SeriesDef> = {
  'pi-production': {
    id: 'pi-production',
    title: '用 pi 构建生产级 Agent',
    subtitle: '九章全动手 · 每章锚定真实代码与线上系统',
    intro:
      '我们造过自己的 Agent 轮子（EasyAgent，Go 全栈开源），也对比过六种主流架构。' +
      '这个系列换一个视角：拿 pi 这个 MIT 协议的极简内核当教材，把「生产级」缺的那几块一块块补上——' +
      '工具层契约、身份与鉴权、与既有系统集成、记忆与并发、模型路由与成本、验收评测、工程化交付。' +
      '九章全部动手：配套开源案例 agent-symbiosis 已部署在公网（中央智能体 + 可插拔能力块 + 审计 + CI/CD），' +
      '每章给出代码路径与可复现步骤，跟着敲一遍就是一遍部署。',
    repo: {
      label: '配套开源案例 nightgopher/agent-symbiosis',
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
          '难题给强模型、简单任务给便宜模型：路由组、thinkingLevel、网关 fallback 与熔断（EasyGateway 实战）。生产账单怎么算、怎么省、怎么不被单家供应商锁死。',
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
};
