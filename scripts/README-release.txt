MONOCHORD ST-1 · 专业乐器调音器 — 交付包
================================================

一、文件说明
------------
1. MONOCHORD-ST1.html
   单文件离线版。所有 JS / CSS / 字体 / 图标 / AudioWorklet 均内嵌在这一个文件里，
   不请求任何外部资源。

   · 手机端：把该文件发送到手机（微信 / QQ / 邮件 / 网盘 / 数据线均可），保存后
     用 Chrome 或 Safari 打开即可，无需联网。
   · 内置测试信号源（Debug Tone）在任何情况下都能使用：展开“内置测试信号源”，
     打开右侧开关，会自动注入 440 Hz 测试音，约 0.6 秒后显示“已锁定”。
     可切换 B0 / E1 / E2 / A2 / A4 及 -15¢ / 0¢ / +15¢ 失谐，验证指针、频闪带、
     频率 / 音分读数与锁定动画。
   · 手机上直接以本地文件（file://）打开时，浏览器出于安全限制通常不允许网页
     使用麦克风；需要麦克风调音时，请把本文件或 web/ 目录部署到 HTTPS 网站后
     访问（localhost 也可）。通过 HTTPS 访问本单文件时，麦克风同样可用。
   · 单文件版没有 Service Worker，不能安装为 PWA；页面右上角显示“离线运行”
     属于正常现象。

2. web/
   完整 PWA 生产构建（多文件静态站点）。把该目录内容部署到任意 HTTPS 静态托管
   （Netlify / Vercel / Cloudflare Pages / GitHub Pages / nginx + TLS 等）后：
   · 可使用内置麦克风或外置声卡 / Line / Instrument 输入；
   · 首次加载后离线可用（Service Worker 预缓存全部资源）；
   · 支持“添加到主屏幕”，以独立应用方式全屏运行。

3. source/
   完整源代码（React 19 + TypeScript + Vite + Tailwind CSS v4 + Vitest）。
   进入 source 目录后执行：
     npm install
     npm run dev            # 本地开发服务器 http://localhost:5173
     npm test               # 运行 83 项 DSP / 跟踪器单元测试
     npm run build          # PWA 生产构建，输出到 dist/
     npm run build:single   # 重新生成单文件版
                            #   release/MONOCHORD-ST1/MONOCHORD-ST1.html

二、快速上手（单文件版）
------------------------
1. 用手机浏览器直接打开 MONOCHORD-ST1.html。
2. 展开“内置测试信号源 (Debug Tone)”，打开右侧开关（无需麦克风）。
3. 约 0.6 秒后进入“已锁定”（翠绿色高亮），可切换测试音与失谐量观察指针和频闪带。
4. 需要麦克风调音时，请通过 HTTPS 访问部署后的 web/ 目录（单文件版也可放在 HTTPS 上）。

三、提示
--------
· 手机浏览器只在安全上下文（HTTPS 或 localhost）下允许麦克风；普通 http://局域网地址不行。
· 电脑端可运行 `npm run preview` 预览 web/ 构建；手机端请使用 HTTPS。
· 详细架构、DSP 精度与测试说明见 source/README.md。
