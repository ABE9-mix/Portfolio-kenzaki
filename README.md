# VENUS — 扫描模型 → 滚动驱动网页

把 130 MB 的 Blender 场景（2,825,140 面的维纳斯扫描 + 8192² 贴图 + 48 帧相机动画）
压成 3.5 MB 的 glb，用 Blender 时间线驱动网页滚动，做成两页 + 页脚的深色瑞士风格个人品牌原型。

## 跑起来

```bash
cd F:\deepseek\venus-web
node server.mjs 8801
# http://127.0.0.1:8801/
```

必须走 http（ES module + importmap，`file://` 打不开）。

## 视觉规则

红白两色，四个字号层级。不再有左右分栏 —— 整页一个红。

| 层 | 类名 | 规格 |
|---|---|---|
| 1 巨型标题 | `.t1` / `.hero-title` | 溢出画面的字号。hero 的 VENUS 用 SVG `textLength` 横贯 100vw、两端对齐、贴底 |
| 2 副标题 | `.t2` | clamp(19px, 2.15vw, 34px)，中文，字距 .3em |
| 3 正文 | `.t3` | clamp(13px, 1.02vw, 15px) |
| 4 批注 | `.t4` | clamp(9px, .74vw, 10.5px)，等宽，大写字距 |

色板只有两个：`--red #d9241a`（印刷朱红，白字对比 4.7:1）、`--white #ffffff`。
装饰只剩一条 3px 白线和极淡网点。没有圆角、没有阴影、没有渐变。

## 页面结构（6 屏）

署名统一为 **kenzakiABE9**（此前误记为 YG，已改）。

| # | id | 类型 | 内容 | 3D |
|---|---|---|---|---|
| 01 | `#p1` | 红底 | VENUS 巨型标题 + 个人介绍（kenzakiABE9） | ✅ |
| — | `#gap1` | 红底·空白 | 只有角标「— 02」，给动画留缓冲 | ✅ |
| 02 | `#p2` | 红底 | OPEN SOURCE / 设计理念 + 开源·共享·改变生活 | ✅ |
| 03 | `#p3` | **黑卡** | 左文右图（Archive） | ❌ |
| 04 | `#p4` | **黑卡** | 产品图 hero + FORM STUDY 叠字 | ❌ |
| 05 | `#pf` | **黑卡** | GET IN TOUCH + 微信小卡片（头像 / 二维码） | ❌ |

## 01 / 02 的鼠标内容（指针设备，≥901px 且 hover:hover）

触屏保持原来的常显排版，只有指针设备进这套交互。

**02 细则：折叠 → 悬停展开**

- 待机：只有三条大标题（`clamp(22px,1.95vw,30px)`），细则 `max-height:0`，序号弱化到 `opacity .8`
- 悬停整组 `.rows:hover`（或 `:focus-within`）：三条**同时**展开——标题收到 15px，细则 `max-height:0→8em` + 淡入，序号转实
- 提示：每条右上角一个 11px 细＋（`li::after` 两条 linear-gradient 十字），展开时 `rotate:45deg` 变 ×
- 单条悬停：该条序号与＋转主色，分割线提亮

**01 索引：划过一行**

- `padding-left` 0 → 20px，`::before` 从 0 长出 13px 红线，序号转主色，分割线提亮

> 关键坑：这些规则必须用 `#p1` / `#p2` 提权。前面的 `.panel.flank .rows h3 { font-size: 15px }`（`0,2,1`）会压过 `.rows h3`（`0,1,1`），
> 大标题根本不生效——实测 idle h3 一直是 14px。
>
> 键盘：`<ol class="rows" tabindex="0">` + `:focus-within`，Tab 到列表即展开，`:focus-visible` 有虚线框。

实测（1440×900）：idle rows 176px / h3 28.08px / p maxH 0；hover rows 286px / h3 15px / p maxH 96px、opacity 1。
1280×720 展开后底部仍余 142px，不溢出。

## 性能：为什么"放一会儿就卡"

先排除泄漏：连续 45 秒 + 来回滚 3 轮 + 静置 20 秒，`JSHeapUsedSize` 稳定在 3.6–5.2 MB，
DOM 节点 1088、事件监听 370、几何 2 / 纹理 3 全部不变——**没有内存泄漏**。卡的是持续开销：

| 原因 | 实测 | 处理 |
|---|---|---|
| 全屏半调 pass 跑在 `devicePixelRatio 2` | RT 2880×1800 = 5.2M 片元/帧，且**永不停止** | `MAX_DPR = 1.5` → 2160×1350，片元 −44% |
| 空转渲染 | 静止时仍按满帧渲染 | 脏标记 `dirty`：无变化整帧跳过，实测静置 6s **渲染 0 帧** |
| 瀑布流 4 条无限动画在 01/02 仍在跑 | `RecalcStyleCount` **+60/秒** | IntersectionObserver 离开 03 即 `animation-play-state: paused` → 归零 |
| 每帧写 `--px/--py` 到 `:root` | 整文档样式失效 | 阈值 0.004 → 0.008 |
| 25 个 `will-change` 合成层 + 90ms 过渡每帧重启 | 长期占显存、过渡永远在重启动 | 保留 2 个，删掉视差元素的过渡与 will-change |

> 按需渲染的两个坑：
> ① 视差是逐帧阻尼收敛的，只渲染"变化帧"会把阻尼掐死在第一帧（`--px` 停在 0.04）。
> 必须把「tgt 与 cur 仍有差」也算作脏。
> ② `Page.captureScreenshot` 没有新帧会挂住——调试时用 `window.__redraw()` 强制出帧。

## 03 的两种进入方式

| 进入方向 | 类名 | 效果 |
|---|---|---|
| 从 02 向下 | `.in.wipe` | 三层色板（红→深红→近黑）自下而上扫过，再依次退出，内容随后浮出 |
| 从 04 向上 | `.in.reveal` | **不播色板**，内容整体自下而上滑入（`p3Rise` 680ms，`translateY 34px`），标题行 30/90/150/210ms 错位 |

方向来自 `window.__snapDir`（`scroll.js` 的 `go()` / `animateTo()` 写入）。

## 04 / 05 的底部图

- **04 FORM STUDY**：`.feature-media` 左右负边距出血到视口两边（`calc(var(--edge) * -1)`），纵向 16% → 版面底边，`object-fit: cover`。
  图片走 `srcset`：`hero-machine.webp`(1400w) + `hero-machine@2x.webp`(2600w)，源图 2699×1552 直接用 lanczos 缩，不再二次压缩。
- **05 CONTACT**：保持纯黑底，不放图。
- 04 的「无界」：`.feature-media` `top:0; bottom:0` + 左右负边距出血，四条边都不再是矩形：
  上缘用 `mask-image: linear-gradient(to bottom, transparent 0, #000 26%)` 融进黑卡，下缘贴边，左右已出血到视口外。
  窄屏重置为普通居中图（`mask-image: none`、`position: relative`）。

## 03 照片墙

右侧无界瀑布流，4 条轨道，每条放全部 19 张再复制一份做无缝循环。

> **四条轨道必须用「不同步长」**（现为 7 / 5 / 11 / 3）。早先用「同一步长 + 不同起点」，而起点不同只是把同一条序列旋转一下——第 1 列和第 3 列会变成完全相同的排列。19 是质数，任何非零步长都与它互质，所以随便挑四个不同的都能遍历全部图片。

```css
.gal-wrap { position:absolute; top:-14%; bottom:-14%; right:0; left:43%;
            grid-template-columns: repeat(4, minmax(0,1fr)); }
```

- **无缝条件**：单份内容高度必须 ≥ 容器可视高度，否则 `-50%` 循环会露黑。加图后单份 2577px > 容器 1152px。
- **速度**：周期与轨道长度挂钩（`-50%` 按元素自身高度算），加图后必须同比放大周期，否则速度会翻倍。现 380/470/430/540s ≈ 5–7 px/s。
- 四条轨道方向交替、速度不同；`.gallery:hover` 暂停。

## 02 → 03 分层揭示

仿 StaggeredMenu 的 prelayers：三层色板（红 → 深红 → 近黑）自下而上依次扫入覆盖，再依次向上退出，最后内容浮出。

- 方向与滚动一致（`translate3d(0, ±100%, 0)`），不是横向。
- **只在从 02 向下进入时播放**；从 04 向上滑回 03 只把内容直接显示。方向读 `window.__snapDir`（在 `scroll.js` 的 `go()` / `animateTo()` 里写入）。
- 触发：IntersectionObserver 可见度 > 45% 播一次，< 2% 复位可重放。
- CSS 用 `p3-anim`（JS 挂，防脚本失败内容不可见）+ `in`（已显示）+ `wipe`（播放动画）三个类，动画全部挂在 `.in.wipe` 上。
- `.gallery { isolation: isolate }` 把色板 z-index 关在面板内，不盖顶栏。

## 竖屏三维取景

竖屏把虚拟舞台比例取接近视口（`w*0.92`）而不是 `0.53w`，再 `camera.setViewOffset(w, h, 0, h*0.14, w, h)` 把取景框下移 → 雕像在画面里上抬。fov 从 45° 降到 28.5°，主体完整可见。桌面走原分支并 `clearViewOffset()`。

#### 文案随鼠标的轻微视差

`main.js` 每帧把阻尼后的视差值写到根节点：

```js
rs.setProperty('--px', parallax.cur.x.toFixed(4));   // -1..1
rs.setProperty('--py', parallax.cur.y.toFixed(4));
```

（差值 > 0.004 才写，避免每帧触发样式重算。）

CSS 侧按层乘不同系数，幅度刻意压小：

| 层 | 位移 |
|---|---|
| `.col-l` | `-9px / +6px` |
| `.col-r` | `-6px / +4px` |
| 栏内 `.t1/.t2/.eyebrow` | 再 `-5px / +3px`（和正文形成内外层差） |
| `#p1 .hero-title` | 只做纵向 `+6px`（横向移会露出通栏空隙） |

左右栏系数不同 → 文字之间有细微的深度差，不是整体平移。`prefers-reduced-motion` 下全部 `transform: none`。

### 01 / 02 版式：三维居中，文案分列两侧

```css
#stage {
  left: 50%; transform: translateX(-50%);
  width: var(--stage-w-c, min(48vw, 76vh));
  mask-image: linear-gradient(to right, transparent 0%, #000 16%, #000 84%, transparent 100%);
}

.panel.flank {
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--stage-w-c) minmax(0, 1fr);
}
```

- 三列栅格：左文案 / 舞台 / 右文案，中列宽度与 `#stage` 用**同一个变量** `--stage-w-c`，
  改宽度只改一处，栅格与画布永远对齐。
- 舞台左右两缘都做 `mask` 淡出（0→16% / 84%→100%），否则画布边界会在红底上留一条硬边。
- 两侧文字各限宽 400 / 430px，`t1` 收到 `clamp(34px, 4.4vw, 70px)`——不然 `SOURCE` 会顶进舞台。
- 01 的分栏：左＝标题/副标/正文，右＝三条索引 + Scroll；02：左＝OPEN SOURCE/设计理念，右＝正文 + 三条目。
- 窄屏（<900px）退回单列：舞台占上方 58vh，两栏依次排在下面。

### 滚动吸附（一次手势 = 一屏）

拦截 `wheel`，一次手势直接走一屏；用 `requestAnimationFrame` 跑 smoothstep，动画期间上锁（`locked`）避免连跳。

| 机制 | 做法 |
|---|---|
| 一次手势一屏 | `wheel` 累计增量过 24px 触发 `go(±1)` |
| 时长随距离 | `dur = 860 × (距离/900)^1.35`，上限 3.2×（p1→p2 两屏 ≈ 2.1s） |
| 不连跳 | 动画期间 `locked`，结束后 90ms 解锁 + 240ms 惯性冷却 |
| 触屏 | 不劫持手势，`touchend` 后按滑动距离翻一屏 |
| 键盘 | ↑↓ / PgUp / PgDn / Space / Home / End |
| 锚点 | 菜单链接走同一套缓动 |

缓动用 smoothstep：峰值速度是平均的 1.50 倍，cubic 是 3.00 倍（中点会「窜」）。实测剖面：

```
cubic      83 → 1510 → 5440 → 2983 → 367    峰值/平均 2.47
smoothstep 442 → 2096 → 3302 → 2476 → 1185   峰值/平均 1.50
```

**过渡屏 `#gap1` 不是吸附点**：只贡献 900px 滚动距离，一次手势从 p1 直达 p2，给相机动画留缓冲。

> 中途试过「自由滚动 + 松手归位」，手感不如这套稳，已回退到本实现（commit `562e915` 的版本）。

### 3D 只在前两页

```js
const showStage = current < 0.52;      // 滚过 02 就淡出
stageEl.classList.toggle('hide', !showStage);
if (ready && showStage) { ...渲染... }   // 同时停止渲染，省 GPU
```

`#stage.hide { opacity: 0 }`，0.45s 过渡。回到上方自动恢复。

### 04 的 hero 图

`img/hero-machine.webp`（1600×920，49 KB；原图 2699×1552 缩到 1600 宽）。

插入前按 `image-subject-bbox` 技能跑了主体包围盒检查：

```
kind=dark  x 18.6–83.4%  y 0–84.9%  center 51.0,42.4  subj_aspect 1.327
```

主体偏横（1.33），所以 `object-fit: contain`（不裁切），容器取图片原生 1600/920。黑底与面板
`#0a0a09` 接近，自然融合；再加一条 `rgba(255,243,238,.07)` 细描边把图片区坐实成「版面」。

标题不居中压图，改成**左下角压在暗幕上**：`.feature::after` 是一层自下而上的渐变
（`.92 → .55 → 0`），保证白字可读，同时不遮机器主体。

装饰三个：

| 元素 | 做法 |
|---|---|
| 网点层 `.feature-dots` | 原占位图的点阵（白 1.5px + 红 2.6px 双频网格），用 `mask-image` 从 74% 处渐入，只留在右侧留白，不糊到机器上 |
| 圆环 | 1px 描边，右上，图片下层 |
| 参考线 | 图片底部，两端带 9px 刻度 |

层级：图 0 → 暗幕 1 → 网点 2 → 标题 3 → 参考线 4。窄屏隐藏网点与暗幕，改成流式堆叠。

### 05 的微信卡片

`aside.wx-card`：深色卡片（`#121110` + 1px 描边），内含

| 元素 | 资源 | 尺寸 |
|---|---|---|
| 头像 | `img/wx-avatar.webp` | 58×44，`object-fit: contain` |
| 微信号 | 文本 | ABE922mix |
| 二维码 | `img/wx-qr.png` | 480px，PNG 保清晰 |

> 头像是「LUMEN」字标，方形裁切会切掉字母，所以用 `contain` + 黑底而不是 `cover`。
> 二维码用 PNG 不用 webp：保持模块边缘锐利，扫得动。

### 图片占位

`.ph` 现在是 CSS 点阵（马赛克质感），带 `PLACEHOLDER · 待替换` 角标。换成真图：

```html
<figure class="ph"><img src="./img/xx.jpg" alt=""></figure>
```

```css
.ph img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ph::after { content: none; }   /* 有图时去掉角标 */
```

> `#p3` 的 `.split-media` 高 `min(72vh,700px)`；`#p4` 的 `.ph-hero` 铺满 `.feature`（`min(78vh,800px)`）。

## 相机动画时间轴

48 帧动画（2s）不再线性铺满整段滚动，而是**在滚到 02 STRUCTURE 时正好播完**：

```js
const ANIM_END = 0.5;                          // 第二屏对齐时的滚动进度
const at = Math.min(current / ANIM_END, 1);    // 0→1 压缩到前半段
action.time = at * clip.duration;
```

| 滚动 | 相机 |
|---|---|
| 0 → 0.5（INDEX → STRUCTURE） | 动画完整播一遍 |
| 0.5 → 1（STRUCTURE → CONTACT） | 停在末帧（面部特写） |

改 `ANIM_END` 就能把「动画结束点」挪到其他屏：0.33 = 第一屏结束，0.66 = 第三屏。

## 视差输入：桌面鼠标 / 移动端重力感应

| 设备 | 输入 | 判定 |
|---|---|---|
| 桌面 | `pointermove` 位置归一化 | `(hover:hover) and (pointer:fine)` |
| 手机 / 平板 | `deviceorientation` 倾角 | `(hover:none) and (pointer:coarse)` 或 `maxTouchPoints>0` |

两者输出同一个 `parallax.tgt`（-1..1），后面的阻尼与绕模型中心旋转完全共用。

### 倾斜实现要点

```js
let dB = beta - base[0], dG = gamma - base[1];   // 相对「手持基准」
if (angle === 90) { [dB, dG] = [-dG, dB]; }       // 横屏轴互换
parallax.tgt.set(clamp1(dG / 22), clamp1(-dB / 22));   // ±22° 到满偏
```

- **必须做基准校准**：取前 6 帧 beta/gamma 均值作为「手持姿态」，否则每个人拿手机的角度不同，一进页面模型就偏到一边。
- **横竖屏轴互换**：按 `screen.orientation.angle` 交换 beta/gamma，否则横屏时左右倾变成上下摆。
- **倾斜模式偏置减半**：`biasScale = 0.42`，否则 `yawBias` 会和倾斜叠加把模型顶出画面。

### iOS 授权

iOS 13+ 必须由用户手势触发 `DeviceOrientationEvent.requestPermission()`，所以手机端会出现一个
「启用重力感应」按钮（`.tilt-btn`，底部居中）。安卓不需要授权，直接生效、按钮不出现。

> 坑：部分 Chromium 也暴露了 `requestPermission` 这个名字，**不能只靠特性检测**判断是否 iOS，
> 否则安卓会被误判成"待授权"而永远不启用。改成 `/iPad|iPhone|iPod/.test(UA)` 判断（iPadOS 13+
> 伪装成 Macintosh，用 `maxTouchPoints > 1` 兜底）。

## 鼠标视差（绕模型中心轨道旋转）

鼠标移动时，相机**沿弧线绕模型中心走约 7.5°**，同时朝向跟着转——转的是观察角度，模型始终留在画面里。

```js
const yaw   = -cur.x * 0.131 + (-0.10) * biasFade;   // ≈7.5° + 偏置
const pitch = -cur.y * 0.131 * 0.62;
// biasFade = max(0, 1 - current/0.5)：偏置只作用于第一屏，滚到 STRUCTURE 后归零
// 否则会把第二屏的面部特写整体带偏
_pq.setFromEuler(_pe.set(pitch, yaw, 0, 'YXZ'));

// 位置绕 pivot 走弧线
_pv.copy(renderCam.position).sub(pivot);
_pv.applyQuaternion(_pq);
renderCam.position.copy(pivot).add(_pv);
// 朝向同步转
renderCam.quaternion.premultiply(_pq);
```

`pivot` = 模型包围盒中心。

### 关键：旋转原点必须在模型上

第一版用 `renderCam.quaternion.multiply(_pq)`，那是**绕相机自身位置原地转头**。因为渲染 fov 只有 16°，转 15° 等于把整屏转走 94%，模型直接飞出画布。

改成绕 pivot 转之后：

| 旋转 | 原地转头（旧） | 绕模型中心（现） |
|---|---|---|
| 1° | 26px，几乎看不出 | 视角微转 |
| 15° | **模型飞出画面** | 明显绕看，模型仍在画内（偏晃，7.5° 更稳） |

同一句「15°」在两种实现里是完全不同的东西。

### 为什么需要一台独立的 renderCam

相机姿态由 glTF 动画驱动。直接改 `camera.position` / `quaternion` 会**逐帧累积**（mixer 在同一 `action.time` 下不一定回写 transform），几帧后模型就飞了。

| 角色 | 作用 |
|---|---|
| `camera`（glTF 那台） | 只读，每帧取世界姿态 |
| `renderCam`（自建） | copy 姿态 → 叠加视差 → 交给 renderer |

### 调参

| 字段 | 现在 | 说明 |
|---|---|---|
| `ampRot` | 0.131 | ≈7.5°。轨道旋转不会出画，15° 也能用但偏晃 |
| `yawBias` | -0.10 | 整体偏置 ≈ -5.7°，把行程往左挪（负值 = 模型左移） |
| 阻尼 | `1-exp(-dt*3.4)` | 越大跟手越快 |

想让构图更稳（模型横向漂移更小），把 `pivot` 从模型中心改成「相机视线上距相机同样的点」：

```js
const dist = camera.position.distanceTo(center);
camera.getWorldDirection(_pv);
pivot.copy(camera.position).addScaledVector(_pv, dist);
```

这样旋转时画面正中的点不动，只有边缘轻微位移。

## 当前效果：同色红半调（可切回马赛克）

`js/main.js` 顶部有一个开关：

```js
let EFFECT = 'halftone';   // 'halftone' | 'mosaic' | 'none'
```

三种切换方式，随手可退：

| 方式 | 用法 |
|---|---|
| 改常量 | `js/main.js` 第 8 行 `EFFECT` 改成 `'mosaic'` |
| 控制台 | `window.__effect('mosaic')` / `window.__effect('halftone')` |
| 键盘 | 按 `H` 一键来回切 |

另有完整备份 `js/main.backup-mosaic.js`（纯马赛克版），要彻底回退直接复盖即可。

### 半调层做了什么

```glsl
// 点径 ∝ sqrt(亮度)：面积正比亮度，这才是半调
float r = sqrt(lum) * uCell * 0.78;
float dotA = 1.0 - smoothstep(r - aa, r + aa, dist);

// 透明像素当成页面红一起铺网点 —— 不扣模型轮廓，直接铺满整块底
vec3 base = mix(uRed, src.rgb, step(0.01, src.a));
float lumB = dot(base, vec3(0.2126, 0.7152, 0.0722));
float rB = sqrt(clamp(lumB, 0.0, 1.0)) * uCell * 0.78;
float dotB = 1.0 - smoothstep(rB - aa, rB + aa, dist);

vec3 ink = mix(uDeep, uRed, smoothstep(0.15, 0.75, lumB));
float a = dotB * g * uStrength;
gl_FragColor = vec4(mix(base, ink, a), 1.0);        // 不透明，整块底都是网点
```

三个参数：

| uniform | 现在 | 说明 |
|---|---|---|
| `uCell` | 6.5 | 网点格子像素，5–8 之间比较细，>12 会明显成块 |
| `uStrength` | 0.62 | 网点最强处的 alpha（铺满全画面，所以比只作用模型时低） |
| `uMaskA/B` | 0.12 / 0.88 | **从下到上渐隐**：`g = 1.0 - smoothstep(uMaskA, uMaskB, vUv.y)`，底部强、顶部淡出 |

> 两个坑：
> ① 早期想把效果只贴在模型上，输出 alpha 透传 `src.a` → 背景没网点。改成不透明 + 背景按 `uRed` 参与计算，才铺满整块底。
> ② 铺满后 canvas 右缘和页面红会有一条接缝，用 `#stage` 的 CSS `mask-image` 在右侧 62%→100% 淡出，并入页面红。

## 着色器调研（shader-lab.html）

`shader-lab.html` 用真实模型并排比较 6 种像素化 / 半调实现，可现场拖 size / angle / edge。

### 官方自带（第一优先）

| 文件 | 类型 | 关键参数 | 观感 |
|---|---|---|---|
| `three/addons/shaders/HalftoneShader.js` + `postprocessing/HalftonePass.js` | 印刷半调 | `shape` 1圆/2椭圆/3线/**4方**/5菱形、`radius`、`rotateR/G/B`、`scatter`、`greyscale` | 真正的网点：点径随亮度变化。方 + 单色最接近马赛克 |
| `three/addons/postprocessing/RenderPixelatedPass.js` | 低分辨率渲染 | `pixelSize`、`normalEdgeStrength`、`depthEdgeStrength` | 保留色彩与明暗，靠 depth/normal 描边，像 3D 像素游戏 |
| `three/addons/shaders/DotScreenShader.js` | 老式点阵 | `scale`、`angle`、`center` | 对比极硬，中间调几乎全黑，不适合摄影质感的模型 |
| `three/addons/effects/AsciiEffect.js` | DOM ASCII | `charSet`、`resolution` | 真字符，但用 DOM 表格实现，性能不可用 |

### 第三方

| 库 | 效果 | 说明 |
|---|---|---|
| `pmndrs/postprocessing` | `PixelationEffect`、`DotScreenEffect`、`GridEffect`、`ScanlineEffect`、`NoiseEffect` | 工业级；自带 EffectComposer，需整套替换 |
| Three.js Journey 的 halftone 课 | 手写半调 | 教学向，讲清"用点径表达明暗"的原理 |
| Shadertoy `halftone` 系列 | 各种变体 | 多为单一 shader，移植需自己接 three 的 uniform |

### 三个坑（都踩过）

1. **多个 pattern pass 会叠加**。HalftonePass 和 DotScreenPass 同时挂在 composer 上时，两者都会跑，画面直接变黑。必须按模式 `pass.enabled = ...`。
2. **`RenderPass` 在构造时就抓住 camera 引用**。之后再 `camera = new PerspectiveCamera(...)`，composer 仍用旧相机 → 构图全错。换相机要同时改 `pass.camera`。
3. **`HalftoneShader` 的 `radius` 是整张画布的像素值**，不是相对单位；1440 宽下 radius 5 密到看不见，需要 ~12–20。

### 圆形半调 + 渐变遮罩（自建，`halftoneGrad` 模式）

官方 `HalftonePass` 只能整屏均匀施加，做不了「局部渐变」。所以这一个是我自己写的：

```glsl
// 网角旋转
mat2 R  = mat2(cos(a), -sin(a), sin(a), cos(a));
vec2 p  = R * (vUv * uRes);
vec2 cellId = floor(p / uCell);
vec2 ctr = (cellId + 0.5) * uCell;
float dist = length(p - ctr);

// 点径 ∝ sqrt(亮度)：面积正比亮度，这才是半调
float r = sqrt(lum) * uCell * 0.72;
float dotA = 1.0 - smoothstep(r - aa, r + aa, dist);
vec3 halftone = mix(uPaper, uInk, dotA);

// 渐变遮罩：左原图 → 右半调
float g = smoothstep(uMaskA, uMaskB, vUv.x);
gl_FragColor = vec4(mix(src.rgb, halftone, g), 1.0);
```

要点：
- **点径用 sqrt(亮度)**，不是直接用亮度。面积正比亮度才是半调；直接用亮度会让亮部点涨得过快。
- **格心反算回 uv 取亮度**（`Ri * ctr / uRes`），不能直接拿当前像素的亮度，否则格内每像素算出的点径不同，点会变形。
- `uCell` 建议 10–14 px。太小（<8）会和模型纹理打架出摩尔纹，看起来像噪点而不是网点。
- `maskA/maskB` 控制过渡区，实测 0.30/0.78 比较自然。

### 结论

- 要"网点感"（点径随明暗变化）→ 抄 `HalftoneShader` 的思路，`shape=4 + greyscale` 直接用
- 要"像素画感"（保留明暗、带描边）→ `RenderPixelatedPass`，观感与现在的平马赛克完全不同
- 现在的自定义实现本质是**色阶量化**，不是半调；想更进一步应让每格点径随亮度变化，而不是只换颜色

### 按钮底与中文注释

- `.sm-btn-bg` 是**独立一层**（`z-index:8`），面板是 `z-index:10`，所以展开时面板盖住按钮底，两种纸色不会打架。展开时还把这一层 `opacity:0` 彻底让位。
- 菜单项改成两列栅格：左 `.sm-panel-item`（大英文），右 `.sm-panel-meta`（数字在上、中文注释在下，右对齐）。
- 之前用 `::after` + `position:absolute` 把数字贴在 `<a>` 上，标题一长（STRUCTURE）`<a>` 就溢出 `.sm-panel-itemWrap{overflow:hidden}`，数字和中文被裁掉——这是改成栅格的原因。

## 导航菜单（StaggeredMenu）

集成 React Bits 的 `StaggeredMenu`。**项目原本没有 React，也没有构建步骤**，所以没有装 React 工具链，而是用 preact + htm 就地移植：

| 原版 | 本版 | 体积 |
|---|---|---|
| react / react-dom | `preact` | 11 KB |
| JSX（需要 babel） | `htm` 模板字符串 | 1.3 KB |
| gsap | `gsap` | 70 KB |
| — | `preact/hooks` | 3.7 KB |

全部落在 `vendor/lib/`，**无 CDN 依赖、无构建、无 babel**。组件的 `useLayoutEffect` 时间线、`gsap.context`、交错动画参数一行没改，只是把 `<>` 换成 `html\`\``、`React.useEffect` 换成 `useEffect`。

### 配色映射

| 元素 | 值 |
|---|---|
| 面板底 | `#fff3ee`（白纸） |
| 菜单字 | `#7d110b`（深红） |
| accent / 编号 | `#8f120c` |
| 交错层（prelayers） | `#e5352b` → `#8f120c` |
| 按钮 | 关：白 / 开：深红（`changeMenuColorOnOpen`） |

红底上开一张白纸，字用深红——和页面本身的红白双色是同一套。

### 两处对原组件的改动

1. **点击菜单项自动收起**：原组件只在点击面板外部时关闭，点锚点跳转后菜单会一直开着。加了一段 `panel.addEventListener('click')`，命中 `<a>` 就调 `closeMenu()`。
2. **隐藏 logo**：页面顶栏已经有 `YG`，组件的 `.sm-logo` 会重复，用 `display: none` 关掉。

顶栏同时让出 `padding-right: calc(var(--edge) + 118px)`，避免 `VENUS / SCAN → WEB` 和按钮打架。

## 装饰层（#deco）

背景上放了一组**不承载信息**的构成图形，作用只是给版面留呼吸、和前景的马赛克语言呼应。全部 1px 描边 / 点阵，透明度 11–34%，`z-index: 2`（在模型之后、文字之前）。

| 元素 | 规格 | 呼应什么 |
|---|---|---|
| `.d-ring` | 30vmin 空心圆，右上 | 圆是构成主义最基本的形 |
| `.d-dots` | 18px 网格点阵，右中 | 与马赛克的方格语言同源 |
| `.d-vline` | 贯穿竖线，x=52.4% | 版心中线 |
| `.d-cross` | 22px 十字，印刷套准标记 | 印刷语汇 |
| `.d-ticks` | 9px 间距短刻度 | 尺规 / 测量 |
| `.d-arc` | 52vmin 圆弧切角，右下 | 与右上圆环对角呼应 |

原则：**位置全部落在文字区之外或字间空隙**，不压正文；透明度上限 34%，远看是「纸的纹理」而不是「图案」。

## 着色器

### 1. 模型双色调（duotone）

在 `MeshStandardMaterial` 的 `tonemapping_fragment` 之后注入，直接改显示色：

```glsl
float L = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
float t = smoothstep(0.015, 0.62, L);
vec3 cDark = vec3(0.150, 0.024, 0.016);   // 暗部 → 深红
vec3 cMid  = vec3(0.780, 0.150, 0.105);   // 中间调 → 砖红
vec3 cLite = vec3(0.950, 0.780, 0.720);   // 亮部 → 暖白
```

模型整体被红晕透，阴影落深红，与红底连成一片。

### 2. 单色马赛克（屏幕空间，post pass）

scene 先渲到 HalfFloat RT，再走一个全屏 pass。

**网格必须平整**：格子数只由 `uCells` 决定，所有判定基于格心 `cellUv`，格内恒定 → 不闪。

```glsl
vec2 gCount = max(floor(uRes / (uCells * pow(3.0, lvl))), vec2(1.0));
vec2 cellIdx = floor(uv * gCount);
vec2 cellUv = (cellIdx + 0.5) / gCount;
```

**多层级（LOD）**：向右累加 34 格 alpha 得到到轮廓的距离 `dE`，越贴边格子越粗；头部 `sy < 0.36` 强制最细格。

**单色**：格内一个纯色，亮度量化 5 档，不做格内圆点（12px 尺度上会读成「中心发光」）。

```glsl
float tone = floor(clamp((lum - 0.22) * 1.9, 0.0, 1.0) * 4.0 + 0.5) / 4.0;
vec3 dotCol = mix(uInk, uPaper, tone);
```

**覆盖**：水平阈值 + 低频噪声 + 两级逐格 hash；头部阈值右移且抖动减半，脸自然落在清晰区（不用面部遮罩）。

**边缘取色**：边缘格格心常落到模型外，向内退 2 格取色，否则采到红底、色块「消失」。

> 试过一版**世界空间**方案：深度反投影出世界坐标、世界格量化、格中心投影回屏幕取色，
> 理论上能真正做到「贴在模型表面」，但透视下格子大小不均、模型边缘的格子被拉伸，
> 视觉上反而不如屏幕空间整齐。已回退，代码不再保留。记录在此避免重复走。

## 仓库与镜像

| 远端名 | 地址 | 用途 |
|---|---|---|
| `origin` | github.com/ABE9-mix/Portfolio-kenzaki | private，交作业 |
| `gitea` | dev.u4008121.nyat.app:31654/kenzakiABE9/Portfolio-kenzaki | 自建，做备份 |

**Gitea 已配置推送镜像 → GitHub**（仓库设置 → 镜像设置）：

- 方向：推送，`sync_on_commit`（每次推送立刻同步）+ `8h` 定期兜底
- 所以日常 `git push`（`pushDefault=gitea`）**先落 Gitea，再由 Gitea 推到 GitHub** —— GitHub 挂掉也不丢代码
- 已验证：只推 Gitea 的 `mirror-test` 分支，10 秒内出现在 GitHub，SHA 一致

需要只推 GitHub 时显式 `git push origin main`。

> 镜像用的是 GitHub 的 OAuth 令牌（从 Windows 凭据管理器读取）。若令牌轮换导致镜像报错，
> 去 Gitea 的镜像设置里把密码换成新的 fine-grained PAT（需 contents:write）。

## 目录

```
venus-web/
├─ index.html            两页 + footer
├─ styles.css            设计令牌 / 大矩形 / 瑞士排版 / 响应式
├─ js/main.js            three 渲染 + 相机动画 + 滚动映射 + 光照
├─ js/background.js      半调网点
├─ dist/venus.glb        优化后的模型 + 相机 + 动画
├─ dist/venus_diffuse.jpg
├─ vendor/               three r187 + GLTFLoader（本地化）
├─ tools/opt_export.py   blend → glb 优化管线
├─ tools/preview.py      EEVEE 快速出图，先确认构图再动前端
├─ tools/cdp.mjs         无头 Chrome 截图 / 控制台采集 / 滚动取样
└─ server.mjs            静态服务器
```

## 换模型

改 `--ratio`（面数）和 `--tex`（贴图边长）即可，脚本自动找面数最多的 mesh 和第一张 ≥1024 的贴图。
相机动画若不在 0–2 s 也不影响，滚动按 `clip.duration` 归一。

## 已知取舍

- 窄屏（<860px）改成图在上 62vh、字在下，模型自动放大一档
- 半调网点是静态的，滚动时不动；要动会牺牲帧率
- 文字全是占位符；`.col` 的 `max-width` 会把内容限制在模型右侧
- 断层边界的模型裁切是有意的（矩形即画框），不是穿帮
