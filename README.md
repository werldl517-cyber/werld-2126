# WERLD · 2126

[转动百年星球](https://werld.loc.cc/) · [English](https://werld.loc.cc/?lang=en) · [轻量时钟](https://werld.loc.cc/century.html)

2026 年 12 月 16 日至 2126 年 12 月 16 日，一共 36,524 天。这个小世界用三种方式呈现时间。

- 在灯塔看一百年还剩多少秒。时钟按 UTC+8 的目标日零点计算。
- 在天文台拖动探测器，观察发射速度如何改变轨道。
- 在森林里输入出生日期，用一周一格的日历回看走过的日子。日期只在当前页面计算，不上传、不保存。

拖动星球可以改变视角，点击星球下方的按钮可以切换昼夜、自转和初始视角。没有 WebGL 2 的浏览器也能通过菜单打开实验。背景音乐需要手动开启。

## 本地开发

使用 Node.js 22.12+ 和 npm。运行 `npm ci` 后执行 `npm run dev`。`npm run build` 会先运行 TypeScript 检查，再生成 `docs/` 目录。GitHub Pages 发布 `main` 分支的 `docs/`，更新时应同时包含源文件和构建产物。自定义域名配置来自 `public/CNAME`。

## 致谢

三维图形使用 Three.js，界面图标使用 Lucide。许可文本见 [第三方许可](public/credits.txt)。
