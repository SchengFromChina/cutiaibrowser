/**
 * 工具目录。
 *
 * 所有条目对外都叫「工具」，用户不需要区分内置、API 或 MCP：
 * - core：内置核心工具，直接暴露给模型；
 * - api：内置 HTTP 适配器，无 key 的默认可用，需要 key 的在插件页配置；
 * - mcp：可一键添加的外部工具服务，配置项会写入环境变量。
 */

export const TOOL_SECTIONS = [
  { id: 'basic', name: '基本', description: '搜索、阅读、文件、命令与日常查询', icon: 'puzzle' },
  { id: 'office', name: '效率与办公', description: '文档表格、翻译、邮件、地图与协作', icon: 'clipboard' },
  { id: 'finance', name: '金融', description: '行情、公告、宏观、加密资产与企业信息', icon: 'chart' },
  { id: 'engineering', name: '开发与工程', description: '代码、包管理、问答、部署与浏览器', icon: 'terminal' },
  { id: 'research', name: '科研', description: '论文、预印本、数据集与学术检索', icon: 'microscope' },
  { id: 'legal', name: '法律', description: '法律法规、政策文件、案例与专业数据库', icon: 'shield' },
  { id: 'other', name: '其他', description: 'RSS、DNS、站点检测、影视、图片与快递', icon: 'grid' }
];

function base(id, section, name, description, opts = {}) {
  return {
    id,
    type: 'tool',
    section,
    name,
    description,
    icon: opts.icon || 'wrench',
    kind: opts.kind || 'api',
    source: opts.source || '内置',
    tags: opts.tags || [],
    auth: opts.auth || [],
    authOptional: Boolean(opts.authOptional),
    brand: opts.brand || '',
    gateway: Boolean(opts.gateway),
    docsUrl: opts.docsUrl || '',
    inputSchema: opts.inputSchema || { type: 'object', properties: {} },
    endpoint: opts.endpoint || '',
    ...opts
  };
}

const str = (description) => ({ type: 'string', description });
const num = (description, extra = {}) => ({ type: 'number', description, ...extra });

const api = (id, section, name, description, opts = {}) => base(id, section, name, description, { ...opts, kind: 'api' });
const local = (id, section, name, description, opts = {}) => base(id, section, name, description, { ...opts, kind: 'local', source: opts.source || '本地' });

const mcp = (id, section, name, description, opts = {}) => base(id, section, name, description, {
  ...opts,
  kind: 'mcp',
  source: opts.source || 'MCP 服务',
  tags: ['外部服务', ...(opts.tags || [])]
});

export const TOOL_PLUGINS = [
  /* -------------------------------- 基本 -------------------------------- */
  base('web-search', 'basic', '联网搜索', '成组检索最新信息：一次发起多个互补查询，返回标题、链接与摘要。', {
    kind: 'core',
    icon: 'globe',
    core: 'web_search',
    source: '内置',
    tags: ['实时信息', '来源'],
    inputSchema: { type: 'object', properties: { query: str('搜索词'), count: num('结果数量，1-10') }, required: ['query'] }
  }),
  base('web-reader', 'basic', '阅读网页', '并行精读多个来源网页并提取正文，适合对照原文与交叉验证。', {
    kind: 'core',
    icon: 'book',
    core: 'read_webpage',
    source: '内置',
    tags: ['网页', '正文'],
    inputSchema: { type: 'object', properties: { url: str('http(s) 绝对地址') }, required: ['url'] }
  }),
  base('files', 'basic', '文件处理', '在当前对话工作区读写、检索与交付文件。', {
    kind: 'core',
    icon: 'folder',
    core: 'files',
    source: '内置',
    tags: ['工作区', '文件', '交付'],
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'read', 'write', 'edit', 'send'] },
        path: str('工作区相对路径'),
        content: str('写入内容'),
        old_text: str('要替换的原文'),
        new_text: str('替换后的文本')
      }
    }
  }),
  base('code-interpreter', 'basic', '命令执行', '在本机工作区执行 Python、PowerShell、Java、Node 等命令。', {
    kind: 'core',
    icon: 'terminal',
    core: 'run_command',
    source: '内置',
    tags: ['命令', 'Python', 'PowerShell'],
    inputSchema: { type: 'object', properties: { command: str('命令行'), timeout_sec: num('超时秒数'), shell: str('可选 shell') }, required: ['command'] }
  }),
  api('wikipedia-search', 'basic', '维基百科', '检索维基百科条目并读取摘要，适合快速建立背景知识。', {
    icon: 'books', tags: ['百科', '背景'],
    docsUrl: 'https://www.mediawiki.org/wiki/API:Search',
    endpoint: 'https://zh.wikipedia.org/w/api.php',
    inputSchema: { type: 'object', properties: { query: str('检索词'), language: str('语言代码，默认 zh') }, required: ['query'] }
  }),
  api('weather-now', 'basic', 'Open-Meteo 天气', '按城市或经纬度查询当前天气与未来三天预报，数据来自 Open-Meteo。', {
    icon: 'compass', tags: ['天气', 'Open-Meteo'],
    docsUrl: 'https://open-meteo.com/en/docs',
    endpoint: 'https://api.open-meteo.com/v1/forecast',
    inputSchema: { type: 'object', properties: { location: str('城市名，例如 北京'), latitude: num('纬度'), longitude: num('经度') } }
  }),
  api('currency-rates', 'basic', 'Frankfurter 汇率', '查询最新汇率并换算金额，数据来自 Frankfurter / 欧洲央行。', {
    icon: 'chart', tags: ['汇率', '货币'],
    docsUrl: 'https://frankfurter.dev/',
    endpoint: 'https://api.frankfurter.dev/v1/latest',
    inputSchema: { type: 'object', properties: { from: str('源货币，例如 USD'), to: str('目标货币，例如 CNY'), amount: num('金额，默认 1') }, required: ['from', 'to'] }
  }),
  api('ip-geo', 'basic', 'IP-API 归属地', '查询 IP 的国家、地区、城市、运营商与时区，数据来自 IP-API。', {
    icon: 'globe', tags: ['IP', '网络'],
    docsUrl: 'https://ip-api.com/docs',
    endpoint: 'http://ip-api.com/json/',
    inputSchema: { type: 'object', properties: { ip: str('IPv4 或域名') }, required: ['ip'] }
  }),
  api('holiday-cn', 'basic', 'Timor 中国节假日', '查询中国法定节假日、调休与工作日安排，数据来自 Timor。', {
    icon: 'calendar', tags: ['节假日', '调休'],
    docsUrl: 'https://timor.tech/api/holiday',
    endpoint: 'https://timor.tech/api/holiday/year/',
    inputSchema: { type: 'object', properties: { year: num('年份，默认今年') } }
  }),
  local('world-time', 'basic', '世界时区', '查询任意时区的当前时间与 UTC 偏移，不需要联网。', {
    icon: 'clock', tags: ['时区', '时间'],
    inputSchema: { type: 'object', properties: { timezone: str('IANA 时区，例如 Asia/Shanghai'), zones: { type: 'array', items: { type: 'string' }, description: '多个时区' } } }
  }),
  api('qr-code', 'basic', 'QR Server 二维码', '把文本或链接生成二维码图片并保存到当前工作区，使用 goQR.me。', {
    icon: 'scan', tags: ['二维码', '图片'], brand: 'goqr.me',
    docsUrl: 'https://goqr.me/api/',
    endpoint: 'https://api.qrserver.com/v1/create-qr-code/',
    inputSchema: { type: 'object', properties: { text: str('要编码的内容'), size: num('像素尺寸，默认 320') }, required: ['text'] }
  }),
  mcp('mcp-fetch', 'basic', 'MCP Fetch 网页抓取', '通过外部工具服务抓取网页并转换为 Markdown，适合复杂页面。', {
    icon: 'globe', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    mcp: { command: 'uvx', args: ['mcp-server-fetch'], env: {} },
    tags: ['网页', 'Markdown']
  }),
  mcp('mcp-memory', 'basic', 'MCP Memory 跨对话记忆', '通过外部工具服务保存跨对话的知识图谱与实体记忆。', {
    icon: 'brain', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'], env: {} },
    tags: ['记忆', '知识图谱']
  }),
  mcp('mcp-sequential-thinking', 'basic', 'MCP Sequential Thinking', '通过外部工具服务把复杂问题拆成可检查的思考步骤。', {
    icon: 'brain', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking'], env: {} },
    tags: ['推理', '步骤']
  }),
  mcp('mcp-time', 'basic', 'MCP Time 时间服务', '通过外部工具服务进行时区转换与时间计算。', {
    icon: 'clock', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    mcp: { command: 'uvx', args: ['mcp-server-time'], env: {} },
    tags: ['时间', '时区']
  }),
  mcp('mcp-brave-search', 'basic', 'Brave Search', '通过 Brave Search API 获取独立索引的搜索结果。', {
    icon: 'search', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://brave.com/search/api/',
    auth: [{ key: 'apiKey', label: 'Brave API Key', secret: true, help: '在 Brave Search API 控制台申请' }],
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-brave-search'], env: { BRAVE_API_KEY: 'apiKey' } },
    tags: ['搜索', 'Brave']
  }),

  /* ----------------------------- 效率与办公 ----------------------------- */
  local('officecli', 'office', 'OfficeCLI 文档引擎', '开源 AI 原生 Office CLI：创建、读取、修改、校验 Word / Excel / PowerPoint，支持结构化 JSON、元素路径、模板合并与 HTML/PNG 渲染；无需安装 Office。首次调用会自动下载官方单文件二进制。', {
    icon: 'file-text',
    source: 'iOfficeAI/OfficeCLI',
    repo: 'https://github.com/iOfficeAI/OfficeCLI',
    docsUrl: 'https://github.com/iOfficeAI/OfficeCLI/wiki',
    logoUrl: 'https://github.com/iOfficeAI.png?size=80',
    logoDomain: 'github.com',
    tags: ['Office', 'Word', 'Excel', 'PowerPoint', 'DOCX', 'XLSX', 'PPTX', '文档', '演示', '表格'],
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'install', 'update', 'run'], description: 'status 查看状态；install/update 安装或更新；run 执行 OfficeCLI 命令。' },
        args: { type: 'array', items: { type: 'string' }, description: 'CLI 参数数组，推荐使用。例如 ["create","deck.pptx"]、["add","deck.pptx","/","--type","slide","--prop","title=Q4"]。' },
        command: str('也可以直接传完整参数串，例如 create deck.pptx'),
        timeout_sec: num('超时秒数，默认 180，最大 1200')
      },
      required: ['action']
    }
  }),
  local('ppt-master', 'office', 'PPT Master 原生演示', '开源演示工作流：把文档、资料或主题转换成可编辑的原生 .pptx，保留 PowerPoint 原生形状、图表、动画与讲稿，也支持模板提取和原生 PPTX 编辑。首次调用会自动下载官方技能包并安装 Python 依赖。', {
    icon: 'presentation',
    source: 'hugohe3/ppt-master',
    repo: 'https://github.com/hugohe3/ppt-master',
    docsUrl: 'https://github.com/hugohe3/ppt-master',
    logoUrl: 'https://github.com/hugohe3.png?size=80',
    logoDomain: 'github.com',
    tags: ['PPT', 'PPTX', '演示', '幻灯片', 'PowerPoint', '原生', '可编辑', '模板', '动画', '讲稿'],
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'install', 'update', 'guide', 'read', 'list', 'search', 'run', 'export'], description: 'guide 加载完整工作流；read/list/search 浏览技能文档；run 执行技能脚本；export 把生成文件复制到工作区。' },
        path: str('read/list/search/export 使用的技能内相对路径，例如 workflows/routing.md、exports/deck.pptx'),
        query: str('search 使用的关键词，例如 chart、animation、routing'),
        limit: num('search 最多返回条数，默认 40'),
        offset: num('read 的起始字符位置，默认 0；大文件分段读取时使用'),
        max_chars: num('read 单次最多返回字符数，默认 60000，最大 120000'),
        script: str('run 使用的脚本相对路径，例如 scripts/project_manager.py'),
        args: { type: 'array', items: { type: 'string' }, description: '传给脚本的参数数组，例如 ["init","demo"]。' },
        command: str('也可以直接传参数串'),
        dest: str('export 的目标路径，相对当前对话工作区'),
        cwd: { type: 'string', enum: ['repo', 'workspace'], description: '脚本工作目录，默认 repo；需要把相对输出写到工作区时用 workspace。' },
        depth: num('list 的递归深度，默认 2'),
        timeout_sec: num('run 超时秒数，默认 300，最大 3600')
      },
      required: ['action']
    }
  }),
  local('csv-analyze', 'office', 'CSV 分析', '读取工作区 CSV，输出字段类型、缺失值、数值统计与样例。', {
    icon: 'table', tags: ['CSV', '数据'],
    inputSchema: { type: 'object', properties: { path: str('工作区内的 CSV 路径'), delimiter: str('分隔符，默认逗号') }, required: ['path'] }
  }),
  local('ics-create', 'office', '日历文件生成', '把事件列表生成 .ics 日历文件，可导入日历应用。', {
    icon: 'calendar', tags: ['日历', 'ICS'],
    inputSchema: {
      type: 'object',
      properties: {
        filename: str('输出文件名，默认 events.ics'),
        events: {
          type: 'array',
          description: '事件数组',
          items: {
            type: 'object',
            properties: {
              title: str('标题'), start: str('开始时间 ISO'), end: str('结束时间 ISO'),
              location: str('地点'), description: str('描述')
            }
          }
        }
      },
      required: ['events']
    }
  }),
  api('mymemory-translate', 'office', 'MyMemory 翻译', '使用 MyMemory 公共接口做中英等多语言互译，无需密钥。', {
    icon: 'languages', tags: ['翻译', '免费'],
    docsUrl: 'https://mymemory.translated.net/doc/spec.php',
    endpoint: 'https://api.mymemory.translated.net/get',
    inputSchema: { type: 'object', properties: { text: str('待翻译文本'), from: str('源语言，例如 zh-CN'), to: str('目标语言，例如 en') }, required: ['text', 'to'] }
  }),
  api('dictionary-en', 'office', 'Free Dictionary 英文词典', '查询英文单词的音标、释义、例句与同义词。', {
    icon: 'book', tags: ['英语', '词典'],
    docsUrl: 'https://dictionaryapi.dev/',
    endpoint: 'https://api.dictionaryapi.dev/api/v2/entries/en/',
    inputSchema: { type: 'object', properties: { word: str('英文单词') }, required: ['word'] }
  }),
  api('books-search', 'office', 'Open Library 图书', '检索 Open Library 图书，返回作者、年份、出版社与链接。', {
    icon: 'books', tags: ['图书', 'Open Library'],
    docsUrl: 'https://openlibrary.org/developers/api',
    endpoint: 'https://openlibrary.org/search.json',
    inputSchema: { type: 'object', properties: { query: str('书名或作者'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('media-search', 'office', 'TVmaze 影视检索', '检索 TVmaze 剧集信息，返回首播日期、类型、简介与链接。', {
    icon: 'play', tags: ['影视', '剧集'],
    docsUrl: 'https://www.tvmaze.com/api',
    endpoint: 'https://api.tvmaze.com/search/shows',
    inputSchema: { type: 'object', properties: { query: str('剧名'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('email-resend', 'office', 'Resend 邮件', '通过 Resend API 发送纯文本或 HTML 邮件。', {
    icon: 'message', tags: ['邮件', 'Resend'],
    docsUrl: 'https://resend.com/docs',
    endpoint: 'https://api.resend.com/emails',
    auth: [
      { key: 'apiKey', label: 'Resend API Key', secret: true, help: '在 resend.com 创建 API Key' },
      { key: 'from', label: '发件地址', placeholder: 'Cuti <noreply@yourdomain.com>', secret: false }
    ],
    inputSchema: {
      type: 'object',
      properties: { to: str('收件人，多个用逗号分隔'), subject: str('主题'), text: str('纯文本正文'), html: str('HTML 正文') },
      required: ['to', 'subject']
    }
  }),
  api('notion-search', 'office', 'Notion 知识库', '搜索 Notion 页面与数据库，返回标题、类型与链接。', {
    icon: 'book', tags: ['Notion', '知识库'],
    docsUrl: 'https://developers.notion.com/reference/search',
    endpoint: 'https://api.notion.com/v1/search',
    auth: [{ key: 'token', label: 'Notion Integration Token', secret: true, help: '创建 Internal Integration 并授予页面权限' }],
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('deepl-translate', 'office', 'DeepL 翻译', '使用 DeepL 做高质量翻译，支持术语与正式语气。', {
    icon: 'languages', tags: ['翻译', 'DeepL'],
    docsUrl: 'https://developers.deepl.com/docs',
    endpoint: 'https://api-free.deepl.com/v2/translate',
    auth: [
      { key: 'apiKey', label: 'DeepL API Key', secret: true, help: '免费版 key 以 :fx 结尾' },
      { key: 'endpoint', label: '自定义 API 端点', placeholder: 'https://api-free.deepl.com/v2/translate', secret: false, optional: true, advanced: true, help: '仅企业版或代理网关需要填写；留空使用官方端点。' }
    ],
    inputSchema: {
      type: 'object',
      properties: { text: str('待翻译文本'), target: str('目标语言，例如 ZH'), source: str('源语言，可留空自动识别') },
      required: ['text', 'target']
    }
  }),
  api('baidu-translate', 'office', '百度翻译', '使用百度翻译开放平台做多语言互译。', {
    icon: 'languages', tags: ['翻译', '百度'], brand: 'baidu.com',
    docsUrl: 'https://fanyi-api.baidu.com/doc/21',
    endpoint: 'https://fanyi-api.baidu.com/api/trans/vip/translate',
    auth: [
      { key: 'appid', label: '百度 AppID', secret: false },
      { key: 'key', label: '百度密钥', secret: true }
    ],
    inputSchema: {
      type: 'object',
      properties: { text: str('待翻译文本'), to: str('目标语言，例如 en'), from: str('源语言，默认 auto') },
      required: ['text', 'to']
    }
  }),
  api('amap-geocode', 'office', '高德地图', '地理编码与地点检索，返回地址、经纬度与行政区。', {
    icon: 'compass', tags: ['地图', '高德'],
    docsUrl: 'https://lbs.amap.com/api/webservice/guide/api/georegeo',
    endpoint: 'https://restapi.amap.com/v3/geocode/geo',
    auth: [{ key: 'key', label: '高德 Web 服务 Key', secret: true, help: '在高德开放平台创建「Web 服务」类型 Key' }],
    inputSchema: { type: 'object', properties: { address: str('地址或地点名'), city: str('城市，可选') }, required: ['address'] }
  }),
  api('qweather-now', 'office', '和风天气', '使用和风天气查询实时天气与生活指数，适合中文地区。', {
    icon: 'compass', tags: ['天气', '和风'],
    docsUrl: 'https://dev.qweather.com/docs/api/',
    endpoint: 'https://devapi.qweather.com/v7/weather/now',
    auth: [{ key: 'key', label: '和风天气 Key', secret: true, help: '在和风天气控制台创建项目并绑定 Key' }],
    inputSchema: { type: 'object', properties: { location: str('城市名或 Location ID'), days: num('预报天数，默认 1') }, required: ['location'] }
  }),
  api('feishu-bot', 'office', '飞书机器人', '向飞书群机器人 Webhook 发送文本消息。', {
    icon: 'message', tags: ['飞书', '通知'],
    docsUrl: 'https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot',
    auth: [{ key: 'webhook', label: '飞书 Webhook URL', secret: true }],
    inputSchema: { type: 'object', properties: { text: str('消息内容') }, required: ['text'] }
  }),
  api('wecom-bot', 'office', '企业微信机器人', '向企业微信群机器人 Webhook 发送文本消息。', {
    icon: 'message', tags: ['企业微信', '通知'], brand: 'weixin.qq.com',
    docsUrl: 'https://developer.work.weixin.qq.com/document/path/91770',
    auth: [{ key: 'webhook', label: '企业微信 Webhook URL', secret: true }],
    inputSchema: { type: 'object', properties: { text: str('消息内容') }, required: ['text'] }
  }),
  mcp('mcp-notion', 'office', 'Notion 工具服务', '通过 Notion 官方工具服务读写页面、数据库与评论。', {
    icon: 'book', source: 'notionhq/notion-mcp-server',
    docsUrl: 'https://github.com/makenotion/notion-mcp-server',
    auth: [{ key: 'token', label: 'Notion Token', secret: true }],
    mcp: { command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: { NOTION_TOKEN: 'token' } },
    tags: ['Notion', '文档']
  }),
  mcp('mcp-slack', 'office', 'Slack 工具服务', '通过 Slack 工具服务读取频道、发送消息与管理上下文。', {
    icon: 'message', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [
      { key: 'botToken', label: 'Slack Bot Token', secret: true },
      { key: 'teamId', label: 'Slack Team ID', secret: false }
    ],
    mcp: {
      command: 'npx', args: ['-y', '@modelcontextprotocol/server-slack'],
      env: { SLACK_BOT_TOKEN: 'botToken', SLACK_TEAM_ID: 'teamId' }
    },
    tags: ['Slack', '协作']
  }),
  mcp('mcp-google-maps', 'office', 'Google 地图服务', '通过 Google Maps 工具服务做地点检索、路线与地理编码。', {
    icon: 'compass', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [{ key: 'apiKey', label: 'Google Maps API Key', secret: true }],
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-google-maps'], env: { GOOGLE_MAPS_API_KEY: 'apiKey' } },
    tags: ['地图', 'Google']
  }),

  /* -------------------------------- 金融 -------------------------------- */
  api('eastmoney-quote', 'finance', '东方财富实时API', '查询 A 股实时行情、涨跌幅、成交额、市盈率与市值，使用东方财富公开行情接口。', {
    icon: 'chart', tags: ['A股', '行情', '东方财富'], brand: 'eastmoney.com',
    docsUrl: 'https://quote.eastmoney.com/',
    endpoint: 'https://push2.eastmoney.com/api/qt/stock/get',
    inputSchema: { type: 'object', properties: { symbol: str('股票代码或名称，例如 600519 / 贵州茅台') }, required: ['symbol'] }
  }),
  api('ths-quote', 'finance', '同花顺实时行情', '查询 A 股实时行情、盘口、换手率、市盈率与市值，使用同花顺公开行情接口。', {
    icon: 'chart', tags: ['A股', '行情', '同花顺'], brand: '10jqka.com.cn',
    docsUrl: 'https://stockpage.10jqka.com.cn/',
    endpoint: 'https://d.10jqka.com.cn/v6/realhead/hs_600519/defer/last.js',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: str('6 位股票代码或名称，例如 600519 / 贵州茅台'),
        market: str('hs 表示沪深 A 股，默认 hs')
      },
      required: ['symbol']
    }
  }),
  api('ifind-quant', 'finance', '同花顺 iFinD 数据', '通过同花顺 iFinD HTTP API 查询实时行情、历史行情、基础数据、宏观经济与智能选股。', {
    icon: 'database', tags: ['同花顺', 'iFinD', '金融数据'], brand: '51ifind.com',
    docsUrl: 'https://quantapi.51ifind.com/',
    endpoint: 'https://quantapi.51ifind.com/api/v1/',
    auth: [{ key: 'refreshToken', label: 'iFinD refresh_token', secret: true, help: '在同花顺 iFinD「超级命令 → 工具 → refresh_token 查询」中获取' }],
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['realtime', 'history', 'basic', 'edb', 'smart'], description: '接口类型，默认 realtime' },
        codes: str('证券代码，多个用逗号分隔，例如 600519.SH,300033.SZ'),
        indicators: str('行情指标，逗号分隔，例如 open,high,low,latest,changeRatio'),
        indicator: str('基础数据指标（action=basic），例如 ths_total_shares_stock'),
        params: str('基础数据指标参数（action=basic），逗号分隔，例如 20240101'),
        startDate: str('开始日期，YYYY-MM-DD'),
        endDate: str('结束日期，YYYY-MM-DD'),
        searchstring: str('智能选股语句（action=smart），例如 主力资金流向'),
        searchtype: str('智能选股范围（action=smart），默认 stock')
      },
      required: []
    }
  }),
  api('cninfo-announcement', 'finance', '巨潮资讯公告检索', '检索巨潮资讯网上市公司公告，返回标题、代码与日期。', {
    icon: 'file-text', tags: ['公告', '上市公司', '巨潮资讯'], brand: 'cninfo.com.cn',
    docsUrl: 'http://www.cninfo.com.cn/',
    endpoint: 'http://www.cninfo.com.cn/new/hisAnnouncement/query',
    inputSchema: { type: 'object', properties: { keyword: str('关键词或公司名'), limit: num('结果数量') } }
  }),
  api('coingecko-price', 'finance', 'CoinGecko 加密行情', '查询加密货币价格、市值与 24 小时涨跌幅。', {
    icon: 'chart', tags: ['Crypto', '行情'],
    docsUrl: 'https://docs.coingecko.com/',
    endpoint: 'https://api.coingecko.com/api/v3/simple/price',
    inputSchema: { type: 'object', properties: { ids: str('币种 id，例如 bitcoin,ethereum'), currencies: str('法币，例如 usd,cny') }, required: ['ids'] }
  }),
  api('sec-edgar-search', 'finance', 'SEC EDGAR 文件检索', '检索美国 SEC EDGAR 全文披露，返回公司、表格类型、日期与链接。', {
    icon: 'library', tags: ['SEC', '美股'],
    docsUrl: 'https://efts.sec.gov/LATEST/search-index?q=',
    endpoint: 'https://efts.sec.gov/LATEST/search-index',
    inputSchema: { type: 'object', properties: { query: str('检索词'), forms: str('表格类型，例如 10-K,8-K'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('alpha-vantage', 'finance', 'Alpha Vantage', '查询全球股票、外汇与加密资产的行情与基本面。', {
    icon: 'chart', tags: ['全球市场', '行情'],
    docsUrl: 'https://www.alphavantage.co/documentation/',
    endpoint: 'https://www.alphavantage.co/query',
    auth: [{ key: 'apiKey', label: 'Alpha Vantage API Key', secret: true }],
    inputSchema: { type: 'object', properties: { symbol: str('交易代码'), fn: str('功能，默认 GLOBAL_QUOTE') }, required: ['symbol'] }
  }),
  api('fred-series', 'finance', 'FRED 宏观数据', '查询美联储经济数据（GDP、CPI、利率、就业等）。', {
    icon: 'chart', tags: ['宏观', 'FRED'],
    docsUrl: 'https://fred.stlouisfed.org/docs/api/fred/',
    endpoint: 'https://api.stlouisfed.org/fred/series/observations',
    auth: [{ key: 'apiKey', label: 'FRED API Key', secret: true }],
    inputSchema: { type: 'object', properties: { seriesId: str('系列 ID，例如 CPIAUCSL'), limit: num('观测数量') }, required: ['seriesId'] }
  }),
  api('tushare', 'finance', 'Tushare 数据', '查询 A 股日线、股票列表与财务数据。', {
    icon: 'database', tags: ['A股', '数据'],
    docsUrl: 'https://tushare.pro/document/2',
    endpoint: 'https://api.tushare.pro',
    auth: [{ key: 'token', label: 'Tushare Token', secret: true }],
    inputSchema: {
      type: 'object',
      properties: {
        apiName: str('接口名，例如 daily / stock_basic'),
        tsCode: str('股票代码，例如 000001.SZ'),
        startDate: str('开始日期 YYYYMMDD'),
        endDate: str('结束日期 YYYYMMDD')
      },
      required: ['apiName']
    }
  }),
  api('tianyancha-search', 'finance', '天眼查企业查询', '查询企业工商信息、股东、风险与司法信息。', {
    icon: 'shield', tags: ['企业', '风控'],
    docsUrl: 'https://open.tianyancha.com/',
    endpoint: 'https://open.api.tianyancha.com/services/open/search/2.0',
    auth: [{ key: 'token', label: '天眼查 Token', secret: true }],
    inputSchema: { type: 'object', properties: { keyword: str('公司名或人名') }, required: ['keyword'] }
  }),
  api('qcc-search', 'finance', '企查查企业查询', '查询企业工商、股东、对外投资与风险信息。', {
    icon: 'shield', tags: ['企业', '风控', '企查查'], brand: 'qcc.com',
    docsUrl: 'https://openapi.qcc.com/',
    endpoint: 'https://api.qichacha.com/ECIV4/Search',
    auth: [
      { key: 'appKey', label: '企查查 AppKey', secret: false },
      { key: 'secretKey', label: '企查查 SecretKey', secret: true }
    ],
    inputSchema: { type: 'object', properties: { keyword: str('公司名或人名'), page: num('页码') }, required: ['keyword'] }
  }),

  /* ----------------------------- 开发与工程 ----------------------------- */
  api('github-search', 'engineering', 'GitHub 检索', '检索仓库、Issue 与用户，返回 star、语言、描述与链接。', {
    icon: 'code', tags: ['GitHub', '代码'],
    docsUrl: 'https://docs.github.com/en/rest/search',
    endpoint: 'https://api.github.com/search/repositories',
    inputSchema: {
      type: 'object',
      properties: { query: str('检索词'), type: str('repositories / issues / users，默认 repositories'), limit: num('结果数量') },
      required: ['query']
    }
  }),
  api('npm-info', 'engineering', 'npm 包信息', '查询 npm 包的版本、依赖、许可证与仓库地址。', {
    icon: 'cube', tags: ['npm', 'JavaScript'],
    docsUrl: 'https://registry.npmjs.org/',
    endpoint: 'https://registry.npmjs.org/',
    inputSchema: { type: 'object', properties: { package: str('包名，例如 react') }, required: ['package'] }
  }),
  api('pypi-info', 'engineering', 'PyPI 包信息', '查询 Python 包的版本、依赖、许可证与项目链接。', {
    icon: 'cube', tags: ['PyPI', 'Python'],
    docsUrl: 'https://pypi.org/pypi/',
    endpoint: 'https://pypi.org/pypi/',
    inputSchema: { type: 'object', properties: { package: str('包名，例如 requests') }, required: ['package'] }
  }),
  api('stackoverflow-search', 'engineering', 'Stack Overflow', '检索编程问答，返回标题、评分、回答数与链接。', {
    icon: 'library', tags: ['问答', '编程'], brand: 'stackoverflow.com',
    docsUrl: 'https://api.stackexchange.com/docs',
    endpoint: 'https://api.stackexchange.com/2.3/search/advanced',
    inputSchema: { type: 'object', properties: { query: str('问题关键词'), tag: str('标签，可选'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('hackernews-top', 'engineering', 'Hacker News', '读取 Hacker News 头条与技术社区热门讨论。', {
    icon: 'zap', tags: ['技术社区', '趋势'], brand: 'ycombinator.com',
    docsUrl: 'https://github.com/HackerNews/API',
    endpoint: 'https://hacker-news.firebaseio.com/v0/topstories.json',
    inputSchema: { type: 'object', properties: { limit: num('条数，默认 10') } }
  }),
  api('dockerhub-search', 'engineering', 'Docker Hub', '检索 Docker 镜像，返回描述、star、拉取量与官方标记。', {
    icon: 'cube', tags: ['Docker', '镜像'],
    docsUrl: 'https://docs.docker.com/docker-hub/api/latest/',
    endpoint: 'https://hub.docker.com/v2/search/repositories/',
    inputSchema: { type: 'object', properties: { query: str('镜像关键词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('rfc-read', 'engineering', 'RFC Editor 文档', '读取 IETF RFC 原文，适合核对协议与标准细节。', {
    icon: 'book', tags: ['RFC', '协议'],
    docsUrl: 'https://www.rfc-editor.org/',
    endpoint: 'https://www.rfc-editor.org/rfc/',
    inputSchema: { type: 'object', properties: { number: num('RFC 编号，例如 9110'), preview: num('返回字符数，默认 12000') }, required: ['number'] }
  }),
  mcp('mcp-filesystem', 'engineering', 'MCP Filesystem 文件系统', '让外部工具服务访问指定目录，进行读写、搜索与目录管理。', {
    icon: 'folder', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [{ key: 'path', label: '允许访问的目录', placeholder: 'D:\\docs', secret: false, arg: true }],
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '{path}'], env: {} },
    tags: ['文件', '目录']
  }),
  mcp('mcp-git', 'engineering', 'MCP Git 仓库', '让外部工具服务读取与操作指定 Git 仓库。', {
    icon: 'code', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [{ key: 'repoPath', label: '仓库绝对路径', placeholder: 'D:\\code\\project', secret: false, arg: true }],
    mcp: { command: 'uvx', args: ['mcp-server-git', '--repository', '{repoPath}'], env: {} },
    tags: ['Git', '仓库']
  }),
  mcp('mcp-playwright', 'engineering', 'Microsoft Playwright MCP', '通过 Playwright 工具服务打开网页、点击、截图与提取内容。', {
    icon: 'globe', source: 'microsoft/playwright-mcp',
    docsUrl: 'https://github.com/microsoft/playwright-mcp',
    mcp: { command: 'npx', args: ['-y', '@playwright/mcp@latest'], env: {} },
    tags: ['浏览器', '自动化']
  }),
  mcp('mcp-sqlite', 'engineering', 'MCP SQLite', '连接本地 SQLite 数据库并执行只读查询。', {
    icon: 'database', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [{ key: 'dbPath', label: 'SQLite 文件路径', placeholder: 'D:\\data\\app.db', secret: false, arg: true }],
    mcp: { command: 'uvx', args: ['mcp-server-sqlite', '--db-path', '{dbPath}'], env: {} },
    tags: ['SQLite', '数据库']
  }),
  mcp('mcp-postgres', 'engineering', 'MCP PostgreSQL', '连接 PostgreSQL 并执行只读查询与结构探索。', {
    icon: 'database', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [{ key: 'connectionString', label: 'PostgreSQL 连接串', placeholder: 'postgresql://user:pass@host/db', secret: true, arg: true }],
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', '{connectionString}'], env: {} },
    tags: ['Postgres', '数据库']
  }),
  mcp('mcp-context7', 'engineering', 'Context7 文档服务', '获取最新版本的库文档与代码示例，减少过时 API。', {
    icon: 'book', source: 'upstash/context7',
    docsUrl: 'https://github.com/upstash/context7',
    authOptional: true,
    auth: [{ key: 'apiKey', label: 'Context7 API Key', secret: true, optional: true, help: '可选；留空也能使用公共配额' }],
    mcp: { command: 'npx', args: ['-y', '@upstash/context7-mcp'], env: { CONTEXT7_API_KEY: 'apiKey' } },
    tags: ['文档', '代码示例']
  }),
  mcp('mcp-github', 'engineering', 'GitHub 工具服务', '通过 GitHub 工具服务管理仓库、Issue、PR 与代码搜索。', {
    icon: 'code', source: 'modelcontextprotocol/servers',
    docsUrl: 'https://github.com/modelcontextprotocol/servers',
    auth: [{ key: 'token', label: 'GitHub Personal Access Token', secret: true }],
    mcp: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: 'token' } },
    tags: ['GitHub', '仓库']
  }),

  /* -------------------------------- 科研 -------------------------------- */
  api('arxiv-search', 'research', 'arXiv 论文', '检索 arXiv 预印本，返回标题、作者、摘要、分类与 PDF 链接。', {
    icon: 'library', tags: ['arXiv', '预印本'],
    docsUrl: 'https://info.arxiv.org/help/api/',
    endpoint: 'http://export.arxiv.org/api/query',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('openalex-search', 'research', 'OpenAlex 学术图谱', '检索论文、作者、机构与引用关系，覆盖广且无需密钥。', {
    icon: 'microscope', tags: ['OpenAlex', '引用'],
    docsUrl: 'https://docs.openalex.org/',
    endpoint: 'https://api.openalex.org/works',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('crossref-search', 'research', 'Crossref DOI', '按标题、作者或主题检索 DOI 元数据，适合核对引用。', {
    icon: 'link', tags: ['DOI', '引用'],
    docsUrl: 'https://api.crossref.org/',
    endpoint: 'https://api.crossref.org/works',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('pubmed-search', 'research', 'PubMed 医学文献', '检索 PubMed / MEDLINE 生物医学文献，返回标题、期刊与 PMID。', {
    icon: 'library', tags: ['医学', 'PubMed'], brand: 'ncbi.nlm.nih.gov',
    docsUrl: 'https://www.ncbi.nlm.nih.gov/books/NBK25501/',
    endpoint: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('semantic-scholar', 'research', 'Semantic Scholar', '检索论文并返回作者、年份、摘要、引用数与 DOI。', {
    icon: 'microscope', tags: ['论文', '引用'],
    docsUrl: 'https://api.semanticscholar.org/',
    endpoint: 'https://api.semanticscholar.org/graph/v1/paper/search',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('zenodo-search', 'research', 'Zenodo 数据集', '检索 Zenodo 开放数据集、软件与预印本，返回 DOI 与下载链接。', {
    icon: 'database', tags: ['数据集', 'Zenodo'],
    docsUrl: 'https://developers.zenodo.org/',
    endpoint: 'https://zenodo.org/api/records',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('datacite-search', 'research', 'DataCite DOI', '检索研究数据、软件与样本的 DataCite DOI 元数据。', {
    icon: 'database', tags: ['DOI', '研究数据'],
    docsUrl: 'https://support.datacite.org/docs/api',
    endpoint: 'https://api.datacite.org/dois',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('europepmc-search', 'research', 'Europe PMC', '检索欧洲 PubMed Central 全文与预印本。', {
    icon: 'library', tags: ['医学', '全文'],
    docsUrl: 'https://europepmc.org/RestfulWebService',
    endpoint: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search',
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('unpaywall', 'research', 'Unpaywall 开放获取', '根据 DOI 查找合法开放获取版本，返回 PDF 与落地页。', {
    icon: 'link', tags: ['开放获取', 'DOI'],
    docsUrl: 'https://unpaywall.org/products/api',
    endpoint: 'https://api.unpaywall.org/v2/',
    auth: [{ key: 'email', label: '联系邮箱', placeholder: 'you@example.com', secret: false, help: 'Unpaywall 要求提供联系邮箱' }],
    inputSchema: { type: 'object', properties: { doi: str('DOI，例如 10.1038/nature12373') }, required: ['doi'] }
  }),
  api('core-api', 'research', 'CORE 开放论文', '检索 CORE 聚合的开放获取论文与全文。', {
    icon: 'library', tags: ['开放获取', '论文'],
    docsUrl: 'https://core.ac.uk/services/api',
    endpoint: 'https://api.core.ac.uk/v3/search/works',
    auth: [{ key: 'apiKey', label: 'CORE API Key', secret: true }],
    inputSchema: { type: 'object', properties: { query: str('检索词'), limit: num('结果数量') }, required: ['query'] }
  }),

  /* -------------------------------- 法律 -------------------------------- */
  api('law-search', 'legal', '国家法律法规数据库', '检索国家法律法规数据库（宪法、法律、行政法规、地方性法规、司法解释），无需密钥。', {
    icon: 'shield', tags: ['法律法规', '官方', '无需密钥'],
    docsUrl: 'https://flk.npc.gov.cn/',
    endpoint: 'https://flk.npc.gov.cn/law-search/search/list',
    inputSchema: {
      type: 'object',
      properties: {
        query: str('关键词，建议使用简称，例如「劳动合同法」，不要带书名号'),
        scope: str('title 或 content，默认 title'),
        exact: { type: 'boolean', description: '是否精确匹配' },
        status: str('effective / amended / repealed / pending，可选'),
        limit: num('结果数量')
      },
      required: ['query']
    }
  }),
  api('law-detail', 'legal', '法律法规全文', '按法规 ID 获取官方元数据、条文目录与全文（优先官方接口，其次公开镜像）。', {
    icon: 'book', tags: ['法条', '全文'],
    docsUrl: 'https://flk.npc.gov.cn/',
    endpoint: 'https://flk.npc.gov.cn/law-search/search/flfgDetails',
    inputSchema: { type: 'object', properties: { id: str('法规 bbbs ID'), preview: num('返回字符数') }, required: ['id'] }
  }),
  api('gov-policy-search', 'legal', '国务院政策文件库', '检索国务院与部委政策文件，返回文号、发文机关、日期与原文链接。', {
    icon: 'file-text', tags: ['政策', '国务院'],
    docsUrl: 'https://www.gov.cn/zhengce/zhengceku/',
    endpoint: 'https://sousuo.www.gov.cn/search-gov/data',
    inputSchema: {
      type: 'object',
      properties: {
        query: str('关键词'),
        scope: str('gwy 国务院文件 / bm 部门文件，默认 gwy'),
        limit: num('结果数量')
      },
      required: ['query']
    }
  }),
  api('gov-rules-search', 'legal', '国家规章库', '检索部门规章与地方政府规章；如遇动态鉴权，可在插件页填写临时 Key。', {
    icon: 'library', tags: ['规章', '政策'],
    docsUrl: 'https://www.gov.cn/zhengce/xxgk/gjgzk/index.htm',
    endpoint: 'https://sousuo.www.gov.cn/search-gov/data',
    authOptional: true,
    auth: [{ key: 'athenaKey', label: '规章库 athenaappkey', secret: true, optional: true, help: '可选；留空时使用公开检索通道，动态 Key 约 1 小时过期' }],
    inputSchema: { type: 'object', properties: { query: str('关键词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('court-cases', 'legal', '人民法院案例库', '连接自备的案例库 API / MCP 网关，检索指导性案例与参考案例。', {
    icon: 'shield', tags: ['案例', '司法'], brand: 'court.gov.cn', gateway: true,
    docsUrl: 'https://rmfyalk.court.gov.cn/',
    endpoint: '自备网关',
    auth: [
      { key: 'baseUrl', label: '案例库网关地址', placeholder: 'http://127.0.0.1:18061', secret: false },
      { key: 'token', label: '访问 Token', secret: true, optional: true }
    ],
    inputSchema: { type: 'object', properties: { query: str('案例关键词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('pkulaw-search', 'legal', '北大法宝', '连接北大法宝 API / 自建网关，检索法律法规、案例与期刊。', {
    icon: 'library', tags: ['法律数据库', '专业'], brand: 'pkulaw.com', gateway: true,
    docsUrl: 'https://www.pkulaw.com/',
    endpoint: '自备网关',
    auth: [
      { key: 'baseUrl', label: '法宝 API 网关', placeholder: 'https://your-gateway.example.com', secret: false },
      { key: 'apiKey', label: 'API Key', secret: true }
    ],
    inputSchema: { type: 'object', properties: { query: str('关键词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('wolterskluwer-search', 'legal', '威科先行', '连接威科先行 API / 自建网关，检索法规、案例与税务内容。', {
    icon: 'library', tags: ['法律数据库', '专业'], brand: 'wolterskluwer.cn', gateway: true,
    docsUrl: 'https://www.wolterskluwer.cn/',
    endpoint: '自备网关',
    auth: [
      { key: 'baseUrl', label: '威科 API 网关', placeholder: 'https://your-gateway.example.com', secret: false },
      { key: 'apiKey', label: 'API Key', secret: true }
    ],
    inputSchema: { type: 'object', properties: { query: str('关键词'), limit: num('结果数量') }, required: ['query'] }
  }),

  /* -------------------------------- 其他 -------------------------------- */
  api('image-gen', 'other', '图片生成', '调用当前配置的图片模型生成图像，并保存到对话工作区。', {
    icon: 'image', tags: ['图像', '创作'],
    docsUrl: 'https://platform.openai.com/docs/api-reference/images',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: str('详细的视觉提示词'),
        size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536'], description: '图片尺寸' },
        count: num('生成数量，1-4')
      },
      required: ['prompt']
    }
  }),
  api('rss-fetch', 'other', 'RSS 订阅读取', '读取 RSS / Atom 订阅并返回最新条目与链接。', {
    icon: 'rss', tags: ['RSS', '订阅'],
    docsUrl: 'https://www.rssboard.org/rss-specification',
    inputSchema: { type: 'object', properties: { url: str('RSS/Atom 地址'), limit: num('条数') }, required: ['url'] }
  }),
  api('dns-lookup', 'other', 'DNS 查询', '通过 DNS-over-HTTPS 查询 A、AAAA、CNAME、MX、TXT 等记录。', {
    icon: 'globe', tags: ['DNS', '网络'],
    docsUrl: 'https://developers.google.com/speed/public-dns/docs/doh',
    endpoint: 'https://dns.google/resolve',
    inputSchema: { type: 'object', properties: { domain: str('域名'), type: str('记录类型，默认 A') }, required: ['domain'] }
  }),
  api('site-status', 'other', '站点可用性', '检查网站 HTTP 状态、响应时间、跳转与页面标题。', {
    icon: 'zap', tags: ['网站', '检测'],
    inputSchema: { type: 'object', properties: { url: str('http(s) 地址') }, required: ['url'] }
  }),
  api('public-ip', 'other', 'ipify 公网 IP', '查询当前出口公网 IP 与基础网络信息。', {
    icon: 'globe', tags: ['网络', 'IP'],
    docsUrl: 'https://www.ipify.org/',
    endpoint: 'https://api.ipify.org?format=json',
    inputSchema: { type: 'object', properties: {} }
  }),
  api('tmdb-search', 'other', 'TMDb 影视库', '检索电影、剧集与演员，返回评分、上映日期与简介。', {
    icon: 'play', tags: ['影视', 'TMDb'],
    docsUrl: 'https://developer.themoviedb.org/docs',
    endpoint: 'https://api.themoviedb.org/3/search/multi',
    auth: [{ key: 'apiKey', label: 'TMDb API Key', secret: true }],
    inputSchema: { type: 'object', properties: { query: str('片名或人名') }, required: ['query'] }
  }),
  api('unsplash-search', 'other', 'Unsplash 图片素材', '检索 Unsplash 高质量图片，返回作者、尺寸与下载链接。', {
    icon: 'image', tags: ['图片', '素材'], brand: 'unsplash.com',
    docsUrl: 'https://unsplash.com/developers',
    endpoint: 'https://api.unsplash.com/search/photos',
    auth: [{ key: 'apiKey', label: 'Unsplash Access Key', secret: true }],
    inputSchema: { type: 'object', properties: { query: str('图片关键词'), limit: num('结果数量') }, required: ['query'] }
  }),
  api('kuaidi100', 'other', '快递查询', '查询快递物流轨迹，需要快递 100 的客户号与授权 Key。', {
    icon: 'cube', tags: ['快递', '物流'],
    docsUrl: 'https://api.kuaidi100.com/document/',
    endpoint: 'https://poll.kuaidi100.com/poll/query.do',
    auth: [
      { key: 'customer', label: '快递 100 Customer', secret: false },
      { key: 'key', label: '快递 100 Key', secret: true }
    ],
    inputSchema: { type: 'object', properties: { com: str('快递公司编码，例如 sf'), num: str('运单号') }, required: ['com', 'num'] }
  }),
  api('webhook-generic', 'other', '通用 Webhook', '向自定义 Webhook 发送 JSON，用于自动化通知与集成。', {
    icon: 'link', tags: ['Webhook', '自动化'], gateway: true,
    endpoint: '自备 Webhook',
    auth: [{ key: 'url', label: 'Webhook URL', secret: true }],
    inputSchema: { type: 'object', properties: { text: str('文本内容'), payload: { type: 'object', description: '自定义 JSON' } } }
  })
];

export function getTool(id) {
  return TOOL_PLUGINS.find((item) => item.id === id) || null;
}
