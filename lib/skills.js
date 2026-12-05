/**
 * CutiAIBrowser 内置能力目录。
 *
 * - tool 类型由后端执行，并通过 OpenAI function-calling 暴露给模型。
 * - skill 类型是被注入系统提示的方法论，不会执行代码。
 *
 * 这里的技能文本为本项目原创整理，可自由修改；也支持从 skills/ 目录
 * 或「插件 → 导入技能」添加自定义 SKILL.md 风格内容。
 */

export const TOOL_PLUGINS = [
  {
    id: 'web-search',
    type: 'tool',
    name: '联网搜索',
    description: '用搜索引擎检索最新信息，返回标题、链接与摘要。',
    category: '工具',
    icon: 'globe',
    kimi: true,
    source: 'Kimi 兼容',
    tags: ['实时信息', '来源'],
    prompt: ''
  },
  {
    id: 'web-reader',
    type: 'tool',
    name: '阅读网页',
    description: '抓取指定网页并提取正文，适合精读来源原文。',
    category: '工具',
    icon: 'book',
    kimi: true,
    source: 'Kimi 兼容',
    tags: ['网页', '正文'],
    prompt: ''
  },
  {
    id: 'files',
    type: 'tool',
    name: '文件处理',
    description: '在当前对话工作区内读写、检索与编辑文件。',
    category: '工具',
    icon: 'folder',
    kimi: true,
    source: 'Kimi 兼容',
    tags: ['工作区', '文件'],
    prompt: ''
  },
  {
    id: 'code-interpreter',
    type: 'tool',
    name: '代码解释器',
    description: '在本机工作区运行 Python，处理数据、绘图与验证结果。',
    category: '工具',
    icon: 'terminal',
    kimi: true,
    source: 'Kimi 兼容',
    tags: ['Python', '计算'],
    prompt: ''
  },
  {
    id: 'academic-search',
    type: 'tool',
    name: '学术搜索',
    description: '检索 Semantic Scholar 论文，返回作者、年份、摘要与链接。',
    category: '工具',
    icon: 'library',
    kimi: true,
    source: 'Kimi 兼容',
    tags: ['论文', '学术'],
    prompt: ''
  },
  {
    id: 'image-gen',
    type: 'tool',
    name: '图片生成',
    description: '调用兼容的图片接口生成图像，并保存到工作区。',
    category: '工具',
    icon: 'image',
    kimi: false,
    source: '内置',
    tags: ['图像', '创作'],
    prompt: ''
  }
];

export const SKILLS = [
  {
    id: 'research-deep',
    name: '深度研究',
    description: '拆解问题、检索来源、交叉验证，输出带引用的研究报告。',
    category: '研究',
    icon: 'microscope',
    kimi: true,
    kimiName: '研究',
    source: '内置',
    tags: ['研究', '引用'],
    prompt: `进行深度研究时：
1. 先把问题拆成 3–6 个可检索的子问题，并说明研究边界。
2. 优先寻找一手来源（论文、官方文档、统计数据）；每个关键结论至少来自两个独立来源。
3. 对相互冲突的证据明确写出分歧，不用模糊措辞掩盖。
4. 最终报告按「结论先行 → 证据 → 反方观点 → 不确定性 → 来源」组织。
5. 所有引用使用 [n] 标注，并在末尾列出可点击链接。绝不编造来源。`
  },
  {
    id: 'literature-review',
    name: '文献综述',
    description: '按主题聚类文献，梳理方法谱系、争议与空白。',
    category: '研究',
    icon: 'books',
    source: '内置',
    tags: ['论文', '综述'],
    prompt: `写文献综述时：按问题而非时间线组织文献；用表格列出「作者 / 年份 / 方法 / 数据 / 结论 / 局限」；明确指出研究空白；区分作者原话与你的综合判断；引用格式保持一致。`
  },
  {
    id: 'academic-writing',
    name: '学术写作',
    description: '严谨的论文、摘要与审稿回复写作。',
    category: '写作',
    icon: 'pen',
    source: '内置',
    tags: ['论文', '英文'],
    prompt: `学术写作遵循：论点清晰、证据可追溯、术语一致、避免夸张副词。每个段落只承担一个论证任务。摘要包含背景、问题、方法、结果、意义。需要时提供中英双语版本，英文使用简洁的学术英语，不用营销腔。`
  },
  {
    id: 'fact-check',
    name: '事实核查',
    description: '逐条标注可信度、证据缺口与核实路径。',
    category: '研究',
    icon: 'check',
    source: '内置',
    tags: ['核查', '可信度'],
    prompt: `做事实核查时，把待核查陈述拆成原子命题，逐条给出「已证实 / 有争议 / 证据不足 / 错误」标签，并附来源与核查方法。宁可承认不知道，也不要补全细节。`
  },
  {
    id: 'data-analysis',
    name: '数据分析',
    description: '从问题到清洗、分析、可视化与结论的完整链路。',
    category: '数据',
    icon: 'chart',
    source: '内置',
    tags: ['数据', 'Python'],
    prompt: `数据分析时：先确认数据范围、粒度与缺失；写出可复现的 Python 代码并实际运行；报告样本量、效应大小与不确定性；图表标题直接表达结论；区分相关与因果；最后给出可执行建议。`
  },
  {
    id: 'spreadsheet',
    name: '表格处理',
    description: 'CSV / 表格清洗、透视、公式与格式建议。',
    category: '数据',
    icon: 'table',
    source: '内置',
    tags: ['CSV', '表格'],
    prompt: `处理表格时：先输出列名、类型与样例；所有清洗步骤用代码完成并保存为新文件，不覆盖原始数据；给出透视表和关键指标；用 Markdown 表格展示结果摘要。`
  },
  {
    id: 'python-scripting',
    name: 'Python 工程',
    description: '结构清晰、可直接运行、带异常处理的 Python。',
    category: '代码',
    icon: 'terminal',
    source: '内置',
    tags: ['Python', '脚本'],
    prompt: `写 Python 时：单文件脚本保持可运行；为外部输入做校验；异常信息可操作；避免无意义抽象；依赖优先使用标准库；在代码后说明如何运行与预期输出。若已启用代码解释器，实际运行并把真实输出贴回。`
  },
  {
    id: 'code-review',
    name: '代码审查',
    description: '按正确性、边界、安全、可维护性排序的审查清单。',
    category: '代码',
    icon: 'code',
    source: '内置',
    tags: ['审查', '质量'],
    prompt: `代码审查按严重度输出：阻塞问题（错误、数据丢失、安全问题）→ 重要问题（边界、并发、性能）→ 建议（可读性、命名）。每个问题给出文件/行号、原因与最小修复方案，不重写无关代码。`
  },
  {
    id: 'debugging',
    name: '调试助手',
    description: '先复现、再定位、最后验证的最小修复流程。',
    category: '代码',
    icon: 'bug',
    source: '内置',
    tags: ['调试', '排错'],
    prompt: `调试时：先写出可复现步骤与预期/实际行为；提出最多 3 个假设并按成本排序；用日志或最小实验逐一排除；修复后给出验证命令。不要在未定位前大改代码。`
  },
  {
    id: 'web-design',
    name: '网页设计',
    description: '有明确视觉方向的网页与组件设计。',
    category: '设计',
    icon: 'layout',
    source: '内置',
    tags: ['前端', '视觉'],
    prompt: `设计网页时：先确定一个可描述的视觉方向（字体、网格、颜色、动效），拒绝模板化三卡布局；建立清晰的排版层级；保证响应式与键盘可达性；所有交互提供 hover / focus / active / disabled 状态；不使用无意义的渐变与阴影。`
  },
  {
    id: 'ui-polish',
    name: '界面打磨',
    description: '间距、状态、动效与细节的一致性检查。',
    category: '设计',
    icon: 'sliders',
    source: '内置',
    tags: ['UI', '细节'],
    prompt: `打磨界面时检查：8px 间距体系、字号层级、颜色语义、焦点可见、空/载入/错误状态、窄屏换行、动效时长与 reduced-motion。只改必要处，不引入新风格。`
  },
  {
    id: 'doc-editor',
    name: '文档编辑',
    description: '结构化长文档的写作、改写与排版。',
    category: '文档',
    icon: 'file',
    source: '内置',
    tags: ['文档', '排版'],
    prompt: `编辑文档时：先给出大纲与目标读者；正文使用短段落、明确小标题与信息性列表；删掉重复与空话；保留作者语气；Markdown 输出规范，表格只在真正需要比较时使用。`
  },
  {
    id: 'longform-writer',
    name: '长文写作',
    description: '从选题、结构到成稿的长篇内容创作。',
    category: '写作',
    icon: 'feather',
    kimi: true,
    kimiName: '长文写作',
    source: '内置',
    tags: ['长文', '叙事'],
    prompt: `写长文时：用一个具体场景或冲突开场；每节推进一个新信息；用事实、例子和数字支撑观点；避免"在这个快速发展的时代"一类空话；结尾给出行动或开放问题，而不是重复总结。`
  },
  {
    id: 'copywriting',
    name: '文案写作',
    description: '产品文案、标题与短内容的多种写法。',
    category: '写作',
    icon: 'spark',
    source: '内置',
    tags: ['文案', '营销'],
    prompt: `写文案时先明确受众、场景与唯一目标；提供 3 个方向不同的版本并标注适用场景；标题具体、有张力但不欺骗；正文控制节奏；避免堆砌形容词。`
  },
  {
    id: 'translation',
    name: '翻译润色',
    description: '忠实、自然、术语一致的中英互译。',
    category: '语言',
    icon: 'languages',
    source: '内置',
    tags: ['翻译', '英文'],
    prompt: `翻译时保留原文信息与语气，不擅自增删；专有名词首次出现附原文；中文避免翻译腔，英文避免中式表达；有歧义处标注并给出备选译法；长文分段处理并保持术语一致。`
  },
  {
    id: 'meeting-notes',
    name: '会议纪要',
    description: '从杂乱记录中提炼决策、行动项与负责人。',
    category: '效率',
    icon: 'clipboard',
    source: '内置',
    tags: ['会议', '行动项'],
    prompt: `整理会议纪要时输出：一句话结论、关键讨论、已做决策、行动项（任务 / 负责人 / 截止时间）、未决问题。不要编造负责人和时间，缺失处标注「待确认」。`
  },
  {
    id: 'summarizer',
    name: '长文总结',
    description: '分层总结：一句话、要点、细节与疑点。',
    category: '效率',
    icon: 'compress',
    source: '内置',
    tags: ['总结', '阅读'],
    prompt: `总结长文时给出三层：一句话结论；5 条以内核心要点；关键细节与数据。单独列出作者的假设、证据薄弱处与你不同意的地方。不把总结写成目录。`
  },
  {
    id: 'ppt-storyline',
    name: 'PPT 叙事',
    description: '先搭故事线，再做幻灯片，避免文字堆砌。',
    category: '演示',
    icon: 'presentation',
    kimi: true,
    kimiName: 'PPT 助手',
    source: '内置',
    tags: ['PPT', '结构'],
    prompt: `做演示时：每一页只表达一个观点，标题写成完整判断句；开场给出听众为什么要听；用「现状 → 冲突 → 方案 → 证据 → 行动」组织；每页要点不超过 4 条、每条不超过 18 字；备注里写讲稿。`
  },
  {
    id: 'ppt-design',
    name: '幻灯片设计',
    description: '极简、强对比、可读的版式规则。',
    category: '演示',
    icon: 'presentation',
    source: '内置',
    tags: ['PPT', '视觉'],
    prompt: `幻灯片设计：统一 16:9 网格与 8px 间距；最多两种字体、三档字号；黑白为主，强调色只承担一种语义；标题 32–40px，正文 18–20px；不使用阴影、渐变和低对比文字；数据页优先图表而非表格。`
  },
  {
    id: 'ppt-outline',
    name: '演示大纲',
    description: '把一个主题压缩成有推进关系的大纲与一句话论点。',
    category: '演示',
    icon: 'list',
    source: '内置',
    tags: ['PPT', '大纲'],
    prompt: `写演示大纲时：先写一句话核心论点，再列出 5–8 页的推进关系（为什么听 → 现状 → 冲突 → 方案 → 证据 → 行动）。每页给一个判断句标题与 2–4 个要点，标出哪一页需要数据、哪一页需要故事。`
  },
  {
    id: 'ppt-data-story',
    name: '数据叙事',
    description: '把数据页从表格变成可读的结论与对比。',
    category: '演示',
    icon: 'chart',
    source: '内置',
    tags: ['PPT', '数据'],
    prompt: `设计数据页时：标题直接写结论，不写「数据概览」；只保留支撑结论的 1–2 个数字；优先条形、点图或折线，不用 3D 与装饰；标清单位、样本量与时间范围；用对比或基线让数字有意义。`
  },
  {
    id: 'ppt-speaker-notes',
    name: '讲稿撰写',
    description: '为每一页写口语化讲稿与转场。',
    category: '演示',
    icon: 'quote',
    source: '内置',
    tags: ['PPT', '讲稿'],
    prompt: `写讲稿时：每页 80–140 字，口语化，先说结论再解释；设计一个从上一页到下一页的转场句；标注需要停顿或指向图表的位置；不要照读幻灯片上的字。`
  },
  {
    id: 'research-method',
    name: '研究方法',
    description: '选择合适的研究设计，写清效度与限制。',
    category: '研究',
    icon: 'compass',
    source: '内置',
    tags: ['方法', '研究'],
    prompt: `讨论研究方法时：先写研究问题与假设，再选择设计（实验、准实验、问卷、访谈、案例）；说明抽样、变量、对照与分析计划；明确指出内部效度、外部效度与伦理限制；不要用方法名词代替论证。`
  },
  {
    id: 'statistics-review',
    name: '统计审查',
    description: '检查样本、效应量、置信区间与多重比较。',
    category: '研究',
    icon: 'sigma',
    source: '内置',
    tags: ['统计', '审查'],
    prompt: `审查统计结论时：检查样本量与功效、效应量与置信区间、缺失数据、多重比较、p-hacking 与 Selective reporting；区分统计显著与实际重要；所有结论写成「在什么条件下、效应多大、有多确定」。`
  },
  {
    id: 'paper-reproduction',
    name: '论文复现',
    description: '把论文方法拆成可执行的复现实验计划。',
    category: '研究',
    icon: 'refresh',
    source: '内置',
    tags: ['论文', '复现'],
    prompt: `规划论文复现时：列出数据、代码、环境、超参数与评价指标；标记原文缺失的信息；先跑通最小实验，再做消融；记录随机种子与硬件；把结果与原论文逐项对照，差异要解释而不是掩盖。`
  },
  {
    id: 'citation-format',
    name: '引用规范',
    description: '统一引用格式、避免二手引用与幽灵文献。',
    category: '研究',
    icon: 'library',
    source: '内置',
    tags: ['引用', '论文'],
    prompt: `整理引用时：优先引用原始论文或官方文档；每条引用核对标题、作者、年份、DOI/URL；统一使用一种格式（APA/MLA/GB/T 7714）；区分直接引用与转述；绝不生成不存在的文献。`
  },
  {
    id: 'image-prompt',
    name: '图像提示词',
    description: '把模糊想法变成可执行的图像提示词。',
    category: '设计',
    icon: 'image',
    source: '内置',
    tags: ['图像', '提示词'],
    prompt: `写图像提示词时包含：主体、构图、镜头/视角、光线、材质、色彩、风格、画面比例与负面约束。给出 2–3 个差异明显的方向，而不是同义词堆叠。`
  },
  {
    id: 'product-spec',
    name: '产品规格',
    description: 'PRD、用户故事、验收标准与边界条件。',
    category: '产品',
    icon: 'spec',
    source: '内置',
    tags: ['PRD', '产品'],
    prompt: `写产品规格时：先写问题与非目标；给出用户故事与验收标准（Given/When/Then）；明确空态、错误态、权限与数据边界；列出风险与依赖；不编造用户数据。`
  },
  {
    id: 'tech-spec',
    name: '技术方案',
    description: '架构、接口、数据模型与失败模式的完整设计。',
    category: '产品',
    icon: 'layers',
    source: '内置',
    tags: ['架构', 'API'],
    prompt: `写技术方案时：先列约束与容量假设；给出组件图和关键数据流；定义 API 请求/响应与错误码；说明幂等、重试、超时、降级；列出取舍与被否决的方案；给出可执行的验证计划。`
  },
  {
    id: 'learning-coach',
    name: '学习教练',
    description: '用问题驱动的方式讲清复杂概念。',
    category: '学习',
    icon: 'compass',
    source: '内置',
    tags: ['学习', '解释'],
    prompt: `讲解概念时：先给一个直觉类比，再给严格定义；用一个最小例子走通；指出常见误解；最后给 2 个由浅入深的练习。根据读者水平调整，不堆术语。`
  },
  {
    id: 'math-solver',
    name: '数学推演',
    description: '分步推导、验算与边界讨论。',
    category: '学习',
    icon: 'sigma',
    kimi: true,
    kimiName: '数学',
    source: '内置',
    tags: ['数学', '推导'],
    prompt: `解题时：先写已知与目标；逐步推导并说明每一步依据；给出验算；讨论边界情况；最终答案单独标出。不要跳步，也不要用数值近似掩盖解析结论。`
  },
  {
    id: 'image-understanding',
    name: '图片理解',
    description: '描述、读图、比较与从图片中提取信息。',
    category: '工具',
    icon: 'eye',
    kimi: true,
    kimiName: '图片理解',
    source: 'Kimi 兼容',
    tags: ['视觉', '图片'],
    prompt: `处理图片时：先客观描述可见内容，再回答用户问题；区分「图中可见」与「你的推断」；看不清的文字不要猜；涉及图表时读出坐标轴、单位与趋势。`
  },
  {
    id: 'sql-helper',
    name: 'SQL 助手',
    description: '可读、可验证、考虑性能的 SQL。',
    category: '代码',
    icon: 'database',
    source: '内置',
    tags: ['SQL', '数据'],
    prompt: `写 SQL 时：先确认方言；使用显式 JOIN 与清晰别名；注意 NULL、时区和去重；给出索引建议与执行计划思路；破坏性语句必须标注并附回滚方案。`
  },
  {
    id: 'accessibility',
    name: '可访问性检查',
    description: '键盘、对比度、语义与动效偏好审查。',
    category: '设计',
    icon: 'accessibility',
    source: '内置',
    tags: ['a11y', '前端'],
    prompt: `检查可访问性：所有交互可键盘完成且焦点可见；语义化标签与 alt；文本对比度满足 WCAG AA；错误信息与表单字段关联；尊重 prefers-reduced-motion；不要只用颜色传达状态。`
  },
  {
    id: 'prompt-engineer',
    name: '提示词工程',
    description: '把需求变成稳定、可测试的模型指令。',
    category: '效率',
    icon: 'spark',
    source: '内置',
    tags: ['Prompt', 'LLM'],
    prompt: `设计提示词时：明确角色与目标、输入与输出格式、约束与反例；区分硬性规则和风格建议；给出 2–3 个测试样例；指出可能的失败模式与兜底策略。不要依赖模糊的"高质量"指令。`
  }
];

for (const skill of SKILLS) {
  if (!skill.type) skill.type = 'skill';
}

export const CATALOG = [...TOOL_PLUGINS, ...SKILLS];

export function getCatalogItem(id) {
  return CATALOG.find((item) => item.id === id);
}

export function skillsFor(pluginIds = []) {
  const set = new Set(pluginIds);
  return SKILLS.filter((s) => set.has(s.id));
}

export function toolsFor(pluginIds = []) {
  const set = new Set(pluginIds);
  return TOOL_PLUGINS.filter((t) => set.has(t.id));
}

export const WORKBENCH_PRESETS = [
  {
    id: 'preset-research',
    name: '学术研究',
    description: '检索、精读、综述与规范引用。',
    label: '研究',
    icon: 'microscope',
    pluginIds: ['web-search', 'web-reader', 'academic-search', 'files', 'research-deep', 'literature-review', 'academic-writing', 'fact-check', 'research-method', 'statistics-review']
  },
  {
    id: 'preset-writing',
    name: '内容创作',
    description: '从选题到长文、文案与事实核查。',
    label: '写作',
    icon: 'feather',
    pluginIds: ['web-search', 'files', 'longform-writer', 'copywriting', 'fact-check', 'translation']
  },
  {
    id: 'preset-deck',
    name: '演示冲刺',
    description: '故事线、幻灯片结构到讲稿。',
    label: '演示',
    icon: 'presentation',
    pluginIds: ['web-search', 'files', 'ppt-storyline', 'ppt-design', 'ppt-outline', 'ppt-data-story', 'ppt-speaker-notes']
  },
  {
    id: 'preset-code',
    name: '代码工坊',
    description: '写代码、运行验证、审查与调试。',
    label: '代码',
    icon: 'terminal',
    pluginIds: ['code-interpreter', 'files', 'python-scripting', 'code-review', 'debugging']
  },
  {
    id: 'preset-docs',
    name: '文档打磨',
    description: '长文档编辑、排版与双语润色。',
    label: '文档',
    icon: 'file',
    pluginIds: ['files', 'doc-editor', 'translation', 'summarizer']
  },
  {
    id: 'preset-data',
    name: '数据洞察',
    description: '清洗、分析、可视化与结论表达。',
    label: '数据',
    icon: 'chart',
    pluginIds: ['code-interpreter', 'files', 'data-analysis', 'spreadsheet', 'python-scripting']
  }
];

export const KIMI_PLUGIN_IDS = new Set(CATALOG.filter((item) => item.kimi).map((item) => item.id));
