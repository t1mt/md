# md2html CLI

将 Markdown 转换为带样式的 HTML，支持主题、代码高亮、数学公式等特性。

## 构建

```bash
node src/cli/build.mjs
```

输出单文件可执行工具 `dist/md2html.mjs`（Node.js >= 22.16.0）。

## 私有包打包（私下安装）

```bash
npm run pack:md2html-cli
```

该命令会：

1. 构建 `src/cli` 产物；
2. 生成私有 npm 安装包 `dist/doocs-md2html-cli-2.1.0-private.0.tgz`。

安装方式（本地或私下分发后安装）：

```bash
# 全局安装
npm i -g ./dist/doocs-md2html-cli-2.1.0-private.0.tgz

# 或项目内安装
npm i ./dist/doocs-md2html-cli-2.1.0-private.0.tgz
```

安装后可直接使用：

```bash
md2html -v
```

## 用法

```bash
# 文件输入，输出到 stdout
./dist/md2html.mjs README.md

# 管道输入
cat article.md | ./dist/md2html.mjs

# 生成完整 HTML5 文档（浏览器预览）
./dist/md2html.mjs --full --theme grace -o output.html README.md

# 生成适合微信公众号粘贴/上传的内联样式 HTML 片段
./dist/md2html.mjs --wechat --theme grace -o output.html README.md
```

## 选项

| 选项                | 说明                                                                |
| ------------------- | ------------------------------------------------------------------- |
| `-o, --output FILE` | 输出到文件（默认 stdout）                                           |
| `-t, --theme NAME`  | 主题：`default`、`grace`、`simple`                                  |
| `--full`            | 输出完整 HTML5 文档：主题样式保留在 `<head><style>`，适合浏览器打开 |
| `--wechat`          | 输出微信公众号友好的 HTML 片段：将主题样式尽量内联到元素自身        |
| `--mac-code`        | macOS 风格代码块头部                                                |
| `--line-numbers`    | 代码块显示行号                                                      |
| `--cite`            | 链接转脚注引用                                                      |
| `--count`           | 文首显示阅读时间                                                    |

## 文件结构

```
src/cli/
├── build.mjs   # esbuild 构建脚本
├── index.ts    # CLI 入口（参数解析、I/O）
├── render.ts   # 渲染封装（调用 @md/core）
└── theme-overrides.ts # CLI 专用主题补丁
```
