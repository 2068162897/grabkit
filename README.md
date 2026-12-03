# GrabKit

多站点工具的用户脚本。头像悬浮球 + 玻璃拟态菜单，按当前网站自动显示可用功能。

## 支持的站点

| 站点 | 功能 |
|---|---|
| **萌玩ACG** | 会员资源一键解析直链 |
| **搜书吧 / 任意 Discuz** | 附件转直链下载 |
| **尚香书院** | 每日签到 + 推广注册（每天约 70 金币） |

其他网站不显示按钮，不干扰浏览。

## 安装

### 方式一：一键安装（推荐）

打开 <https://YOUR_GITHUB.github.io/grabkit/>，点「安装」。

### 方式二：直接点脚本链接

<https://cdn.jsdelivr.net/gh/YOUR_GITHUB/grabkit@main/GrabKit.user.js>

浏览器会唤起 Tampermonkey 的安装页，确认后即可。

> 前提：先装 [Tampermonkey](https://www.tampermonkey.net/) 扩展。

## 更新

脚本内置**强制更新检查**，每次打开站点时比对版本：

```
① cdn.jsdelivr.net/gh/.../version.json   ← 主力（有国内 CDN）
② raw.githubusercontent.com/...          ← 备用
③ 自建站 /dl/grabkit-version.json         ← 兜底
```

三个源按顺序尝试，全部失败就放行（不会卡死）。发现新版本会弹阻断层，点「立即更新」覆盖安装。

## 快捷键

| 按键 | 作用 |
|---|---|
| `Alt + Shift + D` | 打开功能菜单 |

## 偏好设置

全部存在浏览器 `localStorage`，不上传任何数据：

| 键 | 内容 |
|---|---|
| `dlh_agreed` | 是否已读过免责说明 |
| `dlh_splashed` | 启动动画是否已播过 |
| `dlh_pos_btn` / `dlh_pos_panel` | 悬浮球与面板位置 |
| `sxsy_main_uid` | 尚香书院主号 uid（自动识别） |
| `sxsy_email_base` | 收码邮箱 |
| `sxsy_coin_v2` | 今日签到/注册计数 |

清空方式：浏览器控制台执行

```javascript
Object.keys(localStorage).filter(k => /^(dlh_|sxsy_)/.test(k)).forEach(k => localStorage.removeItem(k));
location.reload();
```

## 免责说明

**⚠ 本脚本仅供技术测试与学习交流使用，禁止用于任何商业用途或非法目的。**

**⚠ 如本脚本或相关测试内容侵犯了任何一方的合法权益、违反了相关规定，请立即提出 Issue，我们会在收到通知后第一时间删除并停止使用。**

脚本产生的下载链接来自站点自身公开接口，仅用于验证「权限校验是否到位」这一技术问题。下载文件的著作权归原作者与发布方所有，测试完成后请及时删除本地副本。

脚本不收集、不上传任何数据：不读取账号密码，不发送统计信息，所有解析与下载链接生成都在本地浏览器完成。

## 开发

源码为单个用户脚本文件，直接用 Tampermonkey 的编辑器修改即可。

```
GrabKit.user.js    ← 脚本本体
version.json       ← 更新检查用的版本清单
index.html         ← 安装落地页
```

## License

MIT
