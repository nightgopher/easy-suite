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
    subtitle: '从极简内核到与生产系统结合 · 七章 + 番外',
    intro:
      '我们造过自己的 Agent 轮子（EasyAgent，Go 全栈开源），也对比过六种主流架构。' +
      '这个系列换一个视角：拿 pi 这个 MIT 协议的极简内核当教材，把「生产级」缺的那几块一块块补上——' +
      '工具层契约、身份与鉴权、与既有系统集成、记忆与并发、工程化交付。' +
      '每一章都有真实可跑的代码：配套开源案例 agent-symbiosis（中央智能体 + 可插拔能力块 + 审计 + CI/CD 全链路）。',
    repo: {
      label: '配套开源案例 nightgopher/agent-symbiosis',
      url: 'https://github.com/nightgopher/agent-symbiosis',
    },
    chapters: [
      {
        order: 1,
        title: '为什么是 pi：极简内核的生产哲学',
        description: '4 个内置工具、不到 1000 token 的系统提示词，一个下午能读完的 agent 内核，为什么反而是生产视角的好教材。',
      },
      {
        order: 2,
        title: '从内核到生产还差什么',
        description: '拿 agent-symbiosis 当地图：工具层契约、身份与鉴权、可观测审计、工程化交付，四个缺口逐一填。',
      },
      {
        order: 3,
        title: '自定义工具 = 能力块：TypeBox 与块契约',
        description: 'registerTool 的正确姿势：强类型入参、结构化出参、可区分的错误语义，以及「数与观点分离」纪律。',
      },
      {
        order: 4,
        title: '身份不经过模型：工具层鉴权',
        description: '认证在入口、授权在工具、身份绑在服务端——LLM 永远不说「我是谁」。三角色越权拦截实战。',
      },
      {
        order: 5,
        title: '与生产系统集成：MCP 与可插拔',
        description: '能力块包装既有系统，registerMcpServer 与 registerProvider，块可增删而中央不改。',
      },
      {
        order: 6,
        title: '记忆外置与并发语义',
        description: '对策台账为什么不放在会话里；steer / followUp 的显式选择；「记住历史承诺」的正确实现。',
      },
      {
        order: 7,
        title: '工程化上线：CI/CD、HTTPS 与密钥纪律',
        description: 'GitHub Actions 自动部署、nginx TLS 反代、密钥从密钥库到服务器只走管道——真实上线全记录。',
      },
      {
        order: 8,
        title: '番外：pi 扩展实战（飞书）',
        description: '用 pi-extensions 给 pi 接上飞书长连接：扩展生命周期、消息卡片与工具联动。',
      },
    ],
  },
};
