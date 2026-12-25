import React, { useEffect } from 'react'
import { useAppStore } from './stores/app-store'
import { useChartThemeStore } from './stores/chart-theme-store'
import { useTimezoneStore } from './stores/timezone-store'
import { useLocaleStore } from './i18n'
import { useTrainingStore } from './stores/training-store'
import { useUpdateStore } from './stores/update-store'
import { TitleBar } from './components/common/TitleBar'
import { HubPane } from './components/panels/HubPane'
import { DataSourcePanel } from './components/panels/DataSourcePanel'
import { TrainingPane } from './components/panels/TrainingPane'
import { JournalPane } from './components/panels/JournalPane'
import { SettingsPanel } from './components/panels/SettingsPanel'

export default function App(): React.JSX.Element {
  const activePane = useAppStore((s) => s.activePane)

  useEffect(() => {
    void useChartThemeStore.getState().load()
    void useTimezoneStore.getState().load()
    // 界面语言：先读回来，避免英文用户先闪一下中文
    void useLocaleStore.getState().load()
    // 指标是用户级配置：默认全关，用户改过就跨回测集通用
    void useTrainingStore.getState().loadIndicatorPrefs()
    // 标签库：下单浮窗里一键点亮的常用标签
    void useTrainingStore.getState().loadTagLibrary()
    // 交易成本模型（手续费 + 滑点）：下单/平仓时按它算成交价和佣金
    void useTrainingStore.getState().loadExecutionCost()
    // 自动截图周期：订单平仓后按它离屏截 K 线图
    void useTrainingStore.getState().loadAutoShotSettings()
  }, [])

  /**
   * 版本更新：开机时主进程已经查过一次，这里把状态拉回来并订阅后续广播。
   * 更新状态放在主进程，所以哪怕现在不在设置页，下载进度也一直在走。
   */
  useEffect(() => {
    void useUpdateStore.getState().load()
    return useUpdateStore.getState().bind()
  }, [])

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--surface-0)] text-[var(--text-primary)]">
      <TitleBar />
      {/* 顶栏底线画在标题栏下方第 37px：Windows titleBarOverlay 只遮 0–36px 的右上角
          按钮区，线画在这里才能通栏不被遮；全程只有这一条线，不与旧 border-b 叠加。 */}
      <div className="h-px w-full shrink-0 bg-[var(--border-subtle)]" />
      {/* F1：模块导航已并入 TitleBar；主区域直接铺满，不再有全局 Sidebar */}
      <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
        {activePane === 'hub' && <HubPane />}
        {activePane === 'data' && <DataSourcePanel />}
        {activePane === 'training' && <TrainingPane />}
        {activePane === 'journal' && <JournalPane />}
        {activePane === 'settings' && <SettingsPanel />}
      </main>
    </div>
  )
}
