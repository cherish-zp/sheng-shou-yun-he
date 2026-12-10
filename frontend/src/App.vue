<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useConnectionsStore } from '@/store/connections'
import { useSkinStore } from '@/store/skin'
import type { Connection } from '@/api/types'
import Layout from '@/components/layout/Layout.vue'
import NewConnectionModal from '@/components/connection/NewConnectionModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import SkinBackdrop from '@/components/skin/SkinBackdrop.vue'
import StarryFlowBackdrop from '@/components/theme/StarryFlowBackdrop.vue'
import { useSkinBootstrap } from '@/composables/useSkinBootstrap'

// 皮肤启动:setup 同步执行(先于首渲染)——load() 读偏好,随机模式抽一次。
useSkinBootstrap()
const skinStore = useSkinStore()
const store = useConnectionsStore()
const showNew = ref(false)
// editing 携带被编辑的连接:非 null 时 NewConnectionModal 进入编辑模式并预填。
const editing = ref<Connection | null>(null)
// pendingDelete 记录待删除的连接(id+名称):树上点 🗑 先弹应用内确认
// (window.confirm 在 WKWebView 中不可用),确认后才真正调 store.remove。
const pendingDelete = ref<{ id: string; name: string } | null>(null)

const deleteConfirmMessage = computed(() =>
  pendingDelete.value
    ? `确认删除连接「${pendingDelete.value.name}」？连接配置将被移除，此操作不可恢复。`
    : '',
)

// 当前主题：读 documentElement 的 data-theme（SettingsPanel.apply 切换），
// MutationObserver 使其响应式——星夜流心主题下换用主题自带三层背景、停用流光皮肤。
const currentTheme = ref(document.documentElement.getAttribute('data-theme') ?? 'pink')
let themeObserver: MutationObserver | null = null
const isStarryFlow = computed(() => currentTheme.value === 'starry-flow')

onMounted(() => {
  void store.load()
  themeObserver = new MutationObserver(() => {
    currentTheme.value = document.documentElement.getAttribute('data-theme') ?? 'pink'
  })
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
})

onBeforeUnmount(() => {
  themeObserver?.disconnect()
})

function openNew(): void {
  editing.value = null
  showNew.value = true
}

function openEdit(conn: Connection): void {
  editing.value = conn
  showNew.value = true
}

function closeModal(): void {
  showNew.value = false
  editing.value = null
}

function askRemoveConnection(id: string): void {
  const conn = store.connections.find((c) => c.id === id)
  if (!conn) return
  pendingDelete.value = { id, name: conn.name }
}

async function confirmRemove(): Promise<void> {
  const target = pendingDelete.value
  if (!target) return
  pendingDelete.value = null
  await store.remove(target.id)
}
</script>

<template>
  <div class="app-root">
    <!-- 全局唯一动态背景:星夜流心主题用主题自带三层背景(不透明面层,光晕不侵数据区);
         其余主题用流光皮肤 backdrop。fixed 铺满视口、负 z 层级绘制在内容之下。 -->
    <div class="pointer-events-none fixed inset-0 z-[-1]" aria-hidden="true">
      <StarryFlowBackdrop v-if="isStarryFlow" />
      <SkinBackdrop v-else :skin="skinStore.currentSkin" />
    </div>
    <Layout
      :connections="store.connections"
      @new="openNew"
      @delete-connection="askRemoveConnection"
      @edit-connection="openEdit"
    />
    <NewConnectionModal :show="showNew" :connection="editing" @close="closeModal" />
    <ConfirmDialog
      :show="!!pendingDelete"
      :message="deleteConfirmMessage"
      confirm-text="删除"
      danger
      @confirm="confirmRemove"
      @cancel="pendingDelete = null"
    />
  </div>
</template>

<style>
.app-root { height: 100vh; }
</style>
