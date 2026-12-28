# BadgeVeil

[English](README.md) · [下载离线工具](https://raw.githubusercontent.com/ssqz2zqp2m-del/badgeveil/main/BadgeVeil.html) · [查看示例图片](examples/demo-badge.png)

数字徽章的图案上看不到姓名，PNG 文件里却可能藏着领取人标识或验证链接。BadgeVeil 可以检查这些元数据，另存一份适合分享的副本，全程无需重新编码图像。

**请保留原件用于验证。** 清理会移除嵌入的徽章凭证。发布前还要检查画面上能直接看到的姓名、二维码等个人信息。

## 单张图片处理

1. 下载 [BadgeVeil.html](https://raw.githubusercontent.com/ssqz2zqp2m-del/badgeveil/main/BadgeVeil.html)。如果浏览器显示源码，选择“另存为”，保留 `.html` 扩展名。
2. 用浏览器打开保存的文件，拖入一张不超过 32 MiB 的 PNG 或 APNG 图片。
3. 查看检测结果，下载清理后的副本。

界面支持中文和英文，每次处理一张图片。下载后的工具在本机运行，不向外部发送网络请求。

![BadgeVeil 显示示例徽章的检测结果](docs/workbench.png)

## 批量扫描与清理

需要 Node.js 22.12.0 或更高版本。在仓库根目录运行以下命令即可使用命令行工具，无需安装依赖。

```sh
node bin/badgeveil.mjs scan examples/demo-badge.png
node bin/badgeveil.mjs clean --out share examples/
node bin/badgeveil.mjs scan --json share/
```

第一次扫描返回 `1` 属于预期结果。示例图含有嵌入式徽章、文本和修改时间三项数据。最后一次扫描检查的是 `share/demo-badge.png`，应返回 `0`。

- 支持一次传入多个文件或目录。扫描目录时递归查找 `.png` 文件，扩展名不区分大小写。文件名以短横线开头时，在文件名前加 `--`。
- 目录输入保留目录内的相对路径，单个文件保留原文件名。请指定独立的输出目录，工具会按需创建。遇到符号链接、输入输出目录嵌套、路径冲突或目标文件已存在时会拒绝写入。
- 两条命令都支持 `--json`。报告包含路径、数量和发现类别，不输出元数据原文。文件名也可能包含个人信息，公开报告前请检查。

### 接入 GitHub Actions

在 Linux 或 macOS 的工作流里检出代码并配置 Node.js 22.12 以上版本后，添加下列步骤。把 `public/badges` 换成你要发布的 PNG 文件或目录。用于正式发布时，建议将 `main` 换为已审查的完整提交 SHA。

```yaml
- name: Check public badges
  uses: ssqz2zqp2m-del/badgeveil@main
  with:
    path: public/badges
```

此步骤只读取图片。发现可移除内容或无法完成检查时，工作流会失败。检查结果不打印文件名和元数据值，详情可在本地运行 CLI 查看。

| 退出码 | 含义 |
| --- | --- |
| `0` | 扫描未发现可移除数据，或所有副本均已写入 |
| `1` | 扫描发现可移除数据 |
| `2` | 出错，包括输入无效或未找到匹配文件 |

## 清理范围

| 移除 | 逐字节保留 |
| --- | --- |
| 文本块（`tEXt`、`iTXt`、`zTXt`），包括 Open Badges 和 XMP | 压缩的像素数据、调色板和透明度 |
| EXIF、修改时间和无法识别的辅助块 | 色彩配置、物理分辨率和 APNG 动画数据 |
| `IEND` 之后的附加数据 | PNG 文件签名和必要的结构块 |

工具检查 PNG 结构和数据块 CRC，不解压像素或文本。它无法验证凭证真伪、检测像素中隐藏的信息或保证匿名。保留的色彩配置也可能包含元数据。移除 EXIF 方向信息后，部分看图软件显示的图片方向可能改变。

## JavaScript 接口

```js
import { readFileSync } from 'node:fs'
import { inspectPng, cleanPng } from './src/png.mjs'

const bytes = readFileSync('examples/demo-badge.png')
const report = inspectPng(bytes)
console.log(report.findings.map(item => item.category)) // ['badge', 'text', 'time']
const copy = cleanPng(bytes)
```

两个函数都接收 `Uint8Array`，遇到结构错误会抛出异常。`inspectPng` 返回 `width`、`height`、`animated`、`findings` 和 `trailingBytes`。每项发现包含 `type`、`category` 和 `bytes`，数据块大小包括块头与校验字段。`cleanPng` 返回新的 `Uint8Array`，原始数据保持不变。

## 本地开发

```sh
npm ci
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:web
```

如果已安装 Chrome，可以跳过 Chromium 下载，将环境变量 `BADGEVEIL_CHANNEL` 设为 `chrome` 后执行 `npm run test:web`。

[MIT 许可证](LICENSE)
