# TraderRewind AI 编码防错规范

> **用途**：项目级 AI 编码指令，每次改动代码前后逐条对照。  
> **分工**：本文件管「编码防错与自检门禁」；仓库坐标、发版流程、常用命令与环境事实见 [MEMORY.md](MEMORY.md)。  
> **来源**：基于 2026-12-25～27 开发过程结构化复盘与 `G:\GeminiWorks\TraderRewind-AI编码规范与防错记忆-V1.md`。

---

## 一、五条硬红线（违者必出 bug）

### 1. 严禁混用「全量下标」与「窗口下标」、严禁混用「秒时间戳」与「数组长度」

- 图表渲染层（`ReplayChart.tsx`、`SecondaryChart.tsx`）中，**所有 LWC 逻辑范围与可见 K 线取用必须基于窗口数组**（`viewBars` / `barsRef.current` / `series.data().length`）。
- **禁止**用窗口长度 `visibleCount` 索引全量数组 `bars`。
  - ❌ `const lastBar = bars[visibleCount - 1]`
  - ✅ `const lastBar = viewBars[visibleCount - 1]`
- **禁止**把全量 `cursor` 直接当 LWC 逻辑下标。
  - ❌ `const to = Math.max(0, cursor) + 7`
  - ✅ 发 `recenterSeq` 信号 → 解除回看锁 → 等新窗口就绪 → 用 `series.data().length - 1` 计算局部逻辑范围。
- **禁止**用秒时间戳（如 `wm.to`）和数组长度（`fullBars.length`）直接比较判断边界；一律使用布尔语义字段（如 `hasNewer` / `following` / `reachedHistoryStart`）。
- **禁止**把 `bars[0]?.time` 混入数据集 `identity`（前置补载会改变首根时间，导致误判为换数据集并弹回最新）。

### 2. 调用异步更新后，严禁同步清除 `pending` 标志

- `setFollowLive(true)`、`jumpToLatest()`、`setState`、IPC `fetchWindow` 均为**异步生效**。
- 在调用这些函数的同一同步执行帧内，**`barsRef.current` 仍是旧窗口数据**。
  - ❌ 解锁换窗后立刻 `setVisibleLogicalRange(...)` 并 `pendingRecenterRef.current = false`
  - ✅ 只有**确认当前已处于跟随最新状态**（无需换窗）时才允许同步摆视野并清标志；只要触发了解锁/换窗，**必须保持 `pending = true` 并直接 `return`**，等新 `bars` 到达的 effect 里消费后再清 `pending` 并提前 `return`（防同帧重复写视野）。

### 3. 任何「条件不满足就 `return` 等下次重跑」的逻辑，必须配单次守卫

- 典型场景：长单跨度 > 窗口宽度时，`entryTime` 与 `exitTime` 物理上**不可能同时在同一个窗口内**。
  - ❌ `if (!entryIn || !exitIn) { jumpToTime(entryTime); return }`（无守卫 → 每次 `bars` 更新无限重复跳窗）
  - ✅ 用 `focusPendingRef` / `focusJumpedSeqRef` 记录当前 `seq` 已跳窗过一次：每个 `seq` 最多跳窗 1 次；跳完后只要 `entryIn` 为真即完成定位并标记 `done`。

### 4. 所有程序化 `setVisibleLogicalRange` 必须受代数守卫（`rangeGenRef`）保护

- 任何主动调用 `chart.timeScale().setVisibleLogicalRange(...)` **之前**，必须递增 `rangeGenRef.current`。
- 任何延迟 `requestAnimationFrame` 回调内执行视口写入前，**必须校验代数**：

```ts
const gen = ++rangeGenRef.current
chart.timeScale().setVisibleLogicalRange(target)
requestAnimationFrame(() => {
  if (pointerDownRef.current || rangeGenRef.current !== gen) return
  chartRef.current?.timeScale().setVisibleLogicalRange(target)
})
```

- 长期目标：收敛为单一封装函数 `setProgrammaticRange(range)`，禁止散落裸调。

### 5. `useEffect` 依赖数组与引用稳定性铁律

- **禁止**遗漏 effect 内部读取的响应式数据（如 Q-8：使用了 `viewBars` / `winFrom` / `winTo`，依赖数组却只写了 `[bars, cursor, partialBar, active]`，导致窗口平移后 LWC 数据不刷新）。
- 传给 Worker / Hook 的配置对象（如 `theme`）必须用 `useMemo` 稳定引用，避免每次渲染触发重算风暴。
- 新增 `ref` 必须在同一文件中至少有一处**读取**逻辑；禁止留下「只写不读」的死 `ref`。

---

## 二、数据边界与翻页铁律

1. **空结果 ≠ 清空画面**：`loadOlder` / `prependHistory` 返回空数组时，**保留当前窗口数据不清空**，仅标记 `hasOlder = false` / `reachedHistoryStart = true` 并最多提示一次。
2. **前置补载必须保留重叠段**：用 `getCandlesBefore` 等接口左补数据时，新页严格早于旧页，**必须与旧窗口拼接保留重叠段**，否则时间锚点二分找不到原视野中心 K 线，画面会硬跳一整页。
3. **翻页方向判定禁止用 `bars.length > prevLen`**：在「左补右裁、总长度不变」时恒为 `false`。必须比较首/末根时间戳或使用时间锚点二分。
4. **缓存键按接口语义隔离**：不同语义的查询接口（如 `range` vs `before`）必须使用不同前缀的缓存键，禁止串用。
5. **切换数据集/会话时重置边界标记**：`reachedHistoryStart`、`atStartRef`、`lastTriggerFrom` 等状态必须随会话/数据集/周期变化一起复位。

---

## 三、排查复杂 Bug 的标准顺序（二分契约法）

遇到「画面不动 / 位置错 / 连线不显示」等跨层问题时，**禁止一上来就在最上层猜竞态**。严格按从底到顶的顺序先确认 3 个事实：

1. **数据源层**：`winFrom` / `winTo` / `bars.length` / `bars[0].time` 是否已变成预期值？
2. **图表库层**：`series.data().length` 与 `series.data()[0].time` 是否真的刷新了？（**先排掉 Q-8 这类依赖遗漏**）
3. **渲染与交互层**：坐标映射、逻辑范围、`redraw` 时序是否被延迟 `rAF` 或静音窗覆盖？

哪个环节「承诺与实际不符」，就在哪个环节动刀。

---

## 四、三端一致性必查清单

凡涉及**翻页、归位、聚焦定位、价格跟价、拖拽守卫、快捷键**的改动，提交前必须逐项确认三端是否同口径：

- [ ] **主窗**（`ReplayChart.tsx` + `TrainingPane.tsx`）
- [ ] **分屏格子**（`SecondaryChart.tsx` + `gridWindow`）
- [ ] **独立浮窗**（`PopupApp.tsx` + `use-popup-data-window.ts`）

若用户拍板某端不改，必须在结果文档中明确标注「拍板保留差异」。

---

## 五、提交前机械自检（6 步强制门禁）

在报告「已完成」之前，必须依次完成以下检查并给出结果：

1. **静态编译与单测**：运行 `npm run typecheck`、`npm test`、`npm run build`，全部通过。
2. **异步与守卫自查**：检查本次改动的所有 `useEffect`，确认：
   - 依赖数组包含 effect 内读取的所有 `viewBars` / `winFrom` / `winTo` / 状态变量；
   - 无「刚调异步解锁/取数就同步清 `pending`」的写法；
   - 无「未满足条件就 `return`、且没有单次守卫」的死循环风险。
3. **只写未读检查**：确认本次新增的每个 `ref` / state 都有明确读取点。
4. **单通道/边界文案检查**：若改动了分支数量或配置（如双源→单源），同步搜并修正关联的错误提示与摘要文案。
5. **临时探针清零**：用 `grep` 确认代码中无临时日志、探针或调试标记残留；实机测试遗留的测试画线/状态已清除。
6. **发版前额外 5 项**：版本号已递增 → `CHANGELOG` 已加新节 → 打包输出目录与发布脚本一致 → 相关文档链接同步 → 如为旧仓库迁移，明确提示用户「需手动覆盖安装一次」。
