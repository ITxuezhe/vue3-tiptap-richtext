<template>
  <div
    ref="wrapperRef"
    class="rich-text-editor"
    :class="{ 'is-disabled': disabled, 'is-flex-height': needsBodyHeightCalc || isAutoHeight, 'is-fullscreen': isFullscreen, 'is-auto-height': isAutoHeight, 'is-drag-over': isDragOver }"
    :style="isAutoHeight ? undefined : { height: props.height }"
    @dragenter="onEditorDragEnter"
    @dragover="onEditorDragOver"
    @dragleave="onEditorDragLeave"
    @drop="onEditorDrop"
  >
    <div ref="toolbarWrapRef" class="rte-toolbar-wrap"><Toolbar
      v-if="editor"
      :editor="editor"
      :buttons="effectiveButtons"
      :toolbar-mode="effectiveToolbarMode"
      :upload-image="handleUpload"
      :image-insert-mode="imageInsertMode"
      :image-allow-base64="imageAllowBase64"
      :templates="templates"
      :is-fullscreen="isFullscreen"
      @fullscreen="toggleFullscreen"
      @preview="handlePreview"
      @source="handleSource"
      @help="handleHelp"
    /></div>
    <div class="rte-body" :style="bodyStyle">
      <EditorContent :editor="editor" class="rte-prose-host" />
    </div>

    <!--
      图片上传进度浮层：uploadImage 上传走异步请求，慢网络下此前毫无反馈，
      用户会以为没生效而反复点击。此浮层绝对定位（不参与高度计算、不改布局），上传期间常驻可见。
    -->
    <div v-if="uploading" class="rte-upload-mask">
      <Progress :percent="uploadPercent" size="small" :show-info="false" class="rte-upload-progress" />
      <span class="rte-upload-text">{{ uploadText }}</span>
    </div>

    <!-- 字数统计状态栏（CharacterCount 扩展数据） -->
    <div v-if="editor" ref="statusBarRef" class="rte-statusbar">
      <span class="rte-statusbar-count" :class="{ 'is-over': isOverLimit }">{{ charCount }} 字</span>
      <span v-if="props.maxLength" class="rte-statusbar-limit">上限 {{ props.maxLength }} 字</span>
    </div>

    <!--
      选区浮动工具条：选中文本时显示格式胶囊，选中图片时显示尺寸/删除工具条
      （由 bubbleShouldShow 过滤显示时机，bubbleActive.image 切换内容，二者互斥）。
    -->
    <BubbleMenu
      v-if="editor"
      :editor="editor"
      :should-show="bubbleShouldShow"
      class="rte-bubble"
    >
      <!-- 图片尺寸工具：宽度按比例缩放，高度由 CSS auto 等比计算 -->
      <div v-if="bubbleActive.image" class="rte-bubble-bar rte-bubble-image-bar">
        <button type="button" class="rte-bubble-text-btn" :class="{ 'is-active': selectedImageWidth === '' }" title="恢复原始尺寸" aria-label="恢复图片原始尺寸" @mousedown.prevent @click="setImageWidth(null)">原始</button>
        <button type="button" class="rte-bubble-text-btn" :class="{ 'is-active': selectedImageWidth === '100%' }" title="适应编辑区宽度" aria-label="图片适应编辑区宽度" @mousedown.prevent @click="setImageWidth('100%')">适应宽度</button>
        <button type="button" class="rte-bubble-text-btn" :class="{ 'is-active': selectedImageWidth === '500px' }" title="宽度 500px" aria-label="图片宽度设为 500 像素" @mousedown.prevent @click="setImageWidth('500px')">500px</button>
        <button type="button" class="rte-bubble-text-btn" :class="{ 'is-active': selectedImageWidth === '300px' }" title="宽度 300px" aria-label="图片宽度设为 300 像素" @mousedown.prevent @click="setImageWidth('300px')">300px</button>
        <span class="rte-bubble-sep" />
        <input
          v-model="imageWidthInput"
          class="rte-bubble-width-input"
          type="number"
          min="100"
          max="750"
          placeholder="宽度px"
          aria-label="图片宽度像素（100-750）"
          @keydown.enter="applyCustomImageWidth"
        />
        <button type="button" class="rte-bubble-text-btn" title="应用自定义宽度" aria-label="应用自定义图片宽度" @mousedown.prevent @click="applyCustomImageWidth">应用</button>
        <span class="rte-bubble-sep" />
        <button
          type="button"
          class="rte-bubble-text-btn rte-bubble-text-btn--danger"
          title="删除图片（Delete / Backspace）"
          aria-label="删除图片"
          @mousedown.prevent
          @click="deleteSelectedImage"
        >
          <DeleteOutlined /> 删除
        </button>
      </div>
      <div v-else class="rte-bubble-bar">
        <button type="button" class="rte-bubble-btn" :class="{ 'is-active': bubbleActive.bold }" title="加粗" aria-label="加粗" @mousedown.prevent="toggleBold"><BoldOutlined /></button>
        <button type="button" class="rte-bubble-btn" :class="{ 'is-active': bubbleActive.italic }" title="斜体" aria-label="斜体" @mousedown.prevent="toggleItalic"><ItalicOutlined /></button>
        <button type="button" class="rte-bubble-btn" :class="{ 'is-active': bubbleActive.underline }" title="下划线" aria-label="下划线" @mousedown.prevent="toggleUnderline"><UnderlineOutlined /></button>
        <button type="button" class="rte-bubble-btn" :class="{ 'is-active': bubbleActive.strike }" title="删除线" aria-label="删除线" @mousedown.prevent="toggleStrike"><StrikethroughOutlined /></button>

        <span class="rte-bubble-sep" />

        <div class="rte-bubble-color">
          <button type="button" class="rte-bubble-btn" :class="{ 'is-active': bubblePaletteOpen }" title="文字颜色" aria-label="文字颜色" :aria-expanded="bubblePaletteOpen" @mousedown.prevent="bubblePaletteOpen = !bubblePaletteOpen"><FontColorsOutlined /></button>
          <div v-if="bubblePaletteOpen" class="rte-bubble-palette" @mousedown.prevent>
            <button
              v-for="c in TEXT_COLORS"
              :key="c"
              type="button"
              class="rte-bubble-swatch"
              :style="{ backgroundColor: c }"
              :title="c"
              :aria-label="`设置文字颜色 ${c}`"
              @click="applyColor(c)"
            />
            <button type="button" class="rte-bubble-swatch-clear" title="清除颜色" @click="clearColor">清除</button>
          </div>
        </div>

        <span class="rte-bubble-sep" />

        <button type="button" class="rte-bubble-btn" :class="{ 'is-active': bubbleActive.link }" title="链接" aria-label="链接" @mousedown.prevent="onLink"><LinkOutlined /></button>
      </div>
    </BubbleMenu>

    <div v-if="imageSizeHint" ref="imageTipRef" class="rte-img-tip">{{ imageSizeHint }}</div>

    <a-modal
      v-model:open="sourceOpen"
      title="查看 / 编辑源码（HTML）"
      width="720px"
      :z-index="1100"
      @ok="applySource"
    >
      <textarea v-model="sourceHtml" class="rte-source-textarea" spellcheck="false" aria-label="HTML 源码" />
    </a-modal>

    <a-modal
      v-model:open="previewOpen"
      title="预览内容"
      width="800px"
      :z-index="1100"
      :footer="null"
    >
      <div class="rte-preview-body rte-prose" v-html="previewHtml" />
    </a-modal>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, watchEffect, onMounted, nextTick, onBeforeUnmount } from 'vue'
import { useEditor, EditorContent } from '@tiptap/vue-3'
import { BubbleMenu } from '@tiptap/vue-3/menus'
import type { Editor, Extensions } from '@tiptap/core'
import { message, Progress } from 'ant-design-vue'
import {
  BoldOutlined,
  ItalicOutlined,
  UnderlineOutlined,
  StrikethroughOutlined,
  LinkOutlined,
  FontColorsOutlined,
  DeleteOutlined,
} from '@ant-design/icons-vue'
import { sanitizeHtml, sanitizeMediaUrl, cleanPastedHtml } from './utils/sanitize'
import { createExtensions } from './components/rich-text/extensions'
import Toolbar from './components/rich-text/Toolbar.vue'
import {
  RICH_TEXT_DEFAULT_BUTTONS,
  RICH_TEXT_MOBILE_BUTTONS,
  type RteButton,
} from './config/richTextPresets'

interface Props {
  /** HTML 内容（v-model 双向绑定） */
  modelValue: string
  /** 占位文本 */
  placeholder?: string
  /** 编辑区高度（像素值如 '500px'，或百分比如 '100%' 由 CSS 撑满） */
  height?: string
  /** 是否禁用 */
  disabled?: boolean
  /** 工具栏按钮组（可选，不传则使用内置默认精简工具栏） */
  buttons?: RteButton[][]
  /** 工具栏溢出模式：'wrap'(默认,自动换行多行) | 'sliding'(宽度不够折叠为⋯下拉) | 'floating' */
  toolbarMode?: 'sliding' | 'wrap' | 'floating'
  /** 是否启用移动端自适应（默认 true）。false 时完全由调用方通过 buttons/toolbarMode 控制 */
  responsive?: boolean
  /** 自定义移动端按钮组（不传则用 RICH_TEXT_MOBILE_BUTTONS） */
  mobileButtons?: RteButton[][]
  /** 图片插入交互：'modal'（默认，Modal+Tabs 弹窗）| 'popover'（工具栏按钮下方轻量面板：本地直传+链接） */
  imageInsertMode?: 'modal' | 'popover'
  /** 内容模板预设：一键插入预置 HTML 片段；不传则工具栏不渲染"内容模板"按钮 */
  templates?: { name: string; html: string }[]
  /** 编辑器下方常驻显示的图片上传提示文案（如推荐尺寸/大小限制）；不传则不显示 */
  imageSizeHint?: string
  /** 单张插图大小上限（MB），handleUpload 据此校验；默认 5 */
  imageMaxSizeMB?: number
  /** 图片上传处理函数：接收 File 与可选的进度回调（0-100），返回可访问的图片 URL（Promise）。
   *  进度回调为可选参数，旧的单参数实现向后兼容（拿不到进度时浮层只显示"上传中"文案）。
   *  不传则工具栏"服务器上传"入口不可用（仍可用链接 / 本地 Base64）。 */
  uploadImage?: (file: File, onProgress?: (percent: number) => void) => Promise<string>
  /** 额外 TipTap 扩展（用于 Pro 套餐零侵入注入，如 AI / 协同 / 导出等） */
  extraExtensions?: Extensions
  /** 是否开启字符计数（CharacterCount 扩展），默认 false */
  enableCharCount?: boolean
  /** 最大字数限制（可选）。传入后在状态栏显示上限，超出时计数标红 */
  maxLength?: number
  /** 是否对内容做安全净化（初始化 / 粘贴 / 外部同步 / 预览 / 源码回写），默认 true。
   *  false 为逃生门：完全跳过净化，信任调用方自行保证内容安全 */
  sanitize?: boolean
  /** 是否允许 Base64（data URI）图片，默认 true 保持向后兼容；
   *  false 时粘贴的 data URI 图片被丢弃，统一走服务器上传，避免 HTML 体积膨胀 */
  imageAllowBase64?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  placeholder: '请输入内容...',
  height: '500px',
  disabled: false,
  toolbarMode: 'wrap',
  responsive: true,
  imageMaxSizeMB: 5,
  enableCharCount: false,
  sanitize: true,
  imageAllowBase64: true,
  imageInsertMode: 'modal',
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
}>()

/**
 * 移动端自适应：responsive=true 且处于移动端（max-width:767px）时，
 * 自动切换到精简按钮组（mobileButtons 覆盖 > MOBILE 预设），
 * 否则沿用调用方传入的 buttons 或内置默认精简组。
 */
const isMobile = ref(false)

const effectiveButtons = computed<RteButton[][]>(() => {
  if (props.responsive && isMobile.value) {
    return props.mobileButtons ?? RICH_TEXT_MOBILE_BUTTONS
  }
  return props.buttons ?? RICH_TEXT_DEFAULT_BUTTONS
})

/**
 * 移动端工具栏溢出模式：响应式且处于移动端时强制 'sliding'，
 * 让超出容器宽度的按钮自动折叠进 ⋮ 更多下拉；其余场景沿用调用方设置（默认 'wrap'）。
 */
const effectiveToolbarMode = computed<'sliding' | 'wrap' | 'floating'>(() => {
  if (props.responsive && isMobile.value) return 'sliding'
  return props.toolbarMode
})

const isAutoHeight = computed(
  () => props.height === 'auto',
)
/** 是否需要 JS 测量编辑区 px 高度（固定像素 / 百分比都需要；只有 auto 不需要） */
const needsBodyHeightCalc = computed(() => !isAutoHeight.value)

const wrapperRef = ref<HTMLElement | null>(null)
const toolbarWrapRef = ref<HTMLElement | null>(null)
const statusBarRef = ref<HTMLElement | null>(null)
const imageTipRef = ref<HTMLElement | null>(null)
const bodyHeight = ref<number | null>(null)

/**
 * 编辑区内联高度样式（核心：ProseMirror contenteditable 必须有确定 px 高度才能可靠触发 overflow 滚动）。
 * - 固定像素 / 百分比模式：JS 测量可用高度 − 工具栏高度，写入确定 px
 * - 自动高度模式：不限制高度，编辑区随内容增长、由外层滚动
 */
const bodyStyle = computed(() => {
  // 全屏判断前置：由 CSS flex:1 撑满，不设置固定高度（避免内联 px 与 flex 布局争抢导致撑爆/不铺满）
  if (isFullscreen.value) return {}
  if (isAutoHeight.value) return { height: 'auto', overflow: 'visible', flex: 'none' }
  // 已测量到确定 px：flex: none 禁用 CSS flex:1 的 flex-grow + flex-basis 干扰，让 height 直接生效
  // 未测量时返回空对象，让 CSS flex:1 兜底（初始渲染瞬间，下一帧 JS 测量到位后覆盖）
  return bodyHeight.value != null
    ? { height: `${bodyHeight.value}px`, flex: 'none' }
    : {}
})

/**
 * 元素实际占用的垂直高度（**含上下 margin**）。
 *
 * 🔴 `offsetHeight` **不含 margin**：将来谁给工具栏 / 状态栏 / 提示条加 margin，只按 offsetHeight
 * 扣减就会让容器总高溢出、把底部元素裁掉（表现为文字只剩上半截）。当前三者都无 margin，
 * 用本函数是为了把这类改动直接屏蔽掉。
 */
function outerHeight(el: HTMLElement | null): number {
  if (!el) return 0
  const cs = getComputedStyle(el)
  return el.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0)
}

function updateBodyHeight() {
  if (!needsBodyHeightCalc.value) return
  const wrap = wrapperRef.value
  if (!wrap) return

  const barH = outerHeight(toolbarWrapRef.value)
  // 状态栏（字数统计）占用固定高度，需从编辑区高度中扣除，否则容器总高超出溢出
  const statusH = outerHeight(statusBarRef.value)
  // 图片提示条同理：占用固定高度，不扣掉会顶破 height 导致内容被 overflow 裁掉
  const imgTipH = outerHeight(imageTipRef.value)
  const wrapCS = getComputedStyle(wrap)
  const borderTop = parseInt(wrapCS.borderTopWidth) || 0
  const borderBottom = parseInt(wrapCS.borderBottomWidth) || 0

  const isPercent = typeof props.height === 'string' && props.height.includes('%')

  let targetH = 0

  if (isPercent) {
    // height:100% → 视口可用高度 - wrapper 在视口中的位置 - 边框
    // wrapRect.top 已包含 header/tabs 等 fixed 元素占据的空间
    const wrapRect = wrap.getBoundingClientRect()
    targetH = Math.max(0, window.innerHeight - wrapRect.top - borderTop - borderBottom)
  } else {
    // 固定像素模式：直接从 prop 解析，不依赖 DOM 测量
    targetH = parseInt(props.height) || 0
  }

  // bodyHeight = wrapper 内容区高度 - 工具栏高度 - 状态栏高度 - 图片提示条高度
  const h = targetH - barH - statusH - imgTipH

  // 防抖：只有高度变化超过 2px 才更新，避免 ResizeObserver 振荡
  if (h > 0 && Math.abs(h - (bodyHeight.value || 0)) > 2) {
    bodyHeight.value = h
  }
}

let resizeObserver: ResizeObserver | null = null

// 条件渲染的提示条 / 状态栏（v-if）晚于挂载出现：先读 ref 建立依赖，
// 待其挂载后本 effect 重跑并补挂观察（观察同一元素重复调用是 no-op）。
// onMounted 首次创建观察器时也会直接观察当时已存在的元素。
watchEffect(() => {
  const status = statusBarRef.value
  const tip = imageTipRef.value
  const ro = resizeObserver
  if (!ro) return
  if (status) ro.observe(status)
  if (tip) ro.observe(tip)
})

let mobileMedia: MediaQueryList | null = null

/** matchMedia 变化回调：同步移动端状态，触发 effectiveButtons / effectiveToolbarMode 重算 */
function handleMobileMediaChange(e: MediaQueryList | MediaQueryListEvent) {
  isMobile.value = e.matches
}

/* ----------------------------- 全屏 ----------------------------- */
const isFullscreen = ref(false)

/** 全屏时按 ESC 退出 */
function onFullscreenKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') toggleFullscreen(false)
}

/** fs 可选：传 true/false 指定目标状态，不传则取反 */
function toggleFullscreen(fs?: boolean) {
  isFullscreen.value = fs ?? !isFullscreen.value
  // 进入/退出全屏后焦点回到编辑区，避免焦点丢失导致键盘操作中断
  nextTick(() => editor.value?.commands.focus())
}

// ESC 监听按需挂载：全屏期间才注册全局 keydown，退出即移除（替代常驻监听，减少无谓开销）
watch(isFullscreen, (fs) => {
  if (fs) window.addEventListener('keydown', onFullscreenKeydown)
  else window.removeEventListener('keydown', onFullscreenKeydown)
})

onMounted(() => {
  // 移动端响应式：监听视口宽度，初始即记录当前状态
  mobileMedia = window.matchMedia('(max-width: 767px)')
  isMobile.value = mobileMedia.matches
  mobileMedia.addEventListener('change', handleMobileMediaChange)

  if (!needsBodyHeightCalc.value) return
  nextTick(() => requestAnimationFrame(updateBodyHeight))
  // ResizeObserver：监听 wrapper/工具栏/状态栏/图片提示条尺寸变化，自动重算
  resizeObserver = new ResizeObserver(() => updateBodyHeight())
  if (wrapperRef.value) resizeObserver.observe(wrapperRef.value)
  if (toolbarWrapRef.value) resizeObserver.observe(toolbarWrapRef.value)
  if (statusBarRef.value) resizeObserver.observe(statusBarRef.value)
  if (imageTipRef.value) resizeObserver.observe(imageTipRef.value)
})

watch([needsBodyHeightCalc, () => props.height], () => {
  if (needsBodyHeightCalc.value) {
    nextTick(() => requestAnimationFrame(updateBodyHeight))
  } else {
    bodyHeight.value = null
  }
})

/* ----------------------------- 拖拽上传 ----------------------------- */
/** 文件拖到编辑区上方时高亮，明确告知这里是拖拽上传的触发区域 */
const isDragOver = ref(false)

function isFileDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files')
}
function onEditorDragEnter(event: DragEvent) {
  if (!props.disabled && isFileDrag(event)) isDragOver.value = true
}
function onEditorDragOver(event: DragEvent) {
  if (!props.disabled && isFileDrag(event)) {
    event.preventDefault() // 允许 drop，同时阻止浏览器直接打开文件
    isDragOver.value = true
  }
}
function onEditorDragLeave(event: DragEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (!el?.contains(event.relatedTarget as Node | null)) isDragOver.value = false
}
function onEditorDrop(event: DragEvent) {
  isDragOver.value = false
  if (!isFileDrag(event)) return
  // ProseMirror 在编辑区内处理 drop 后会自己 preventDefault（defaultPrevented=true）。
  // 落在工具栏/状态栏等编辑区之外的文件不会被插入，这里兜底阻止默认行为并提示，
  // 避免浏览器直接打开/导航到该文件。
  if (event.defaultPrevented) return
  event.preventDefault()
  if (!props.disabled && Array.from(event.dataTransfer?.files ?? []).length) {
    message.warning('请将图片拖入编辑区上传')
  }
}

/* ----------------------------- 图片上传 ----------------------------- */
/** 图片上传中（驱动编辑区内的进度浮层） */
const uploading = ref(false)
/** 上传进度 0-100（调用方拿不到总量时停在 0，浮层文案仍提示「上传中」） */
const uploadPercent = ref(0)
/** 浮层文案：拿不到进度（percent 恒 0）时不显示百分比，避免看起来「卡在 0%」 */
const uploadText = computed(() =>
  uploadPercent.value > 0 ? `图片上传中 ${uploadPercent.value}%…` : '图片上传中…',
)

/**
 * 宽松判断图片文件：MIME 优先，缺失时用扩展名兜底（部分拖拽来源不带 type）。
 * 白名单不含 svg：避免把可携带脚本的矢量图当作正文插图上传。
 */
function isImageFile(file: File): boolean {
  if (/^image\/svg\+xml$/i.test(file.type)) return false
  return file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
}

/**
 * 实际上传执行（复用 handleUpload 的校验与进度浮层）。
 * @param onProgress 进度回调，透传给调用方的 uploadImage（旧实现忽略该参数也不受影响）
 * @param manageMask 是否由本次调用管理进度浮层；批量拖入时由外层统一开关，避免每张图之间闪烁
 */
async function uploadFile(file: File, onProgress?: (percent: number) => void, manageMask = true): Promise<string> {
  if (!isImageFile(file)) throw new Error('只能上传图片文件！')
  const isLtMax = file.size / 1024 / 1024 < props.imageMaxSizeMB
  if (!isLtMax) throw new Error(`图片大小不能超过 ${props.imageMaxSizeMB}MB！`)
  if (!props.uploadImage) {
    throw new Error('未配置图片上传服务（uploadImage prop），请使用链接或本地上传。')
  }
  if (manageMask) {
    uploading.value = true
    uploadPercent.value = 0
  }
  try {
    const url = await props.uploadImage(file, onProgress)
    if (!url) throw new Error('upload failed')
    // 服务端返回的链接也要过媒体白名单，杜绝 data:/javascript: 之类的地址进入文档
    const safeUrl = props.sanitize ? sanitizeMediaUrl(url, 'media') : url
    if (!safeUrl) throw new Error('图片地址无效，请重试')
    return safeUrl
  } finally {
    // 成功 / 失败都收起浮层（失败提示由调用方或 catch 负责，避免双重提示）
    if (manageMask) {
      uploading.value = false
      uploadPercent.value = 0
    }
  }
}

/** 上传入口（透传进度回调给调用方的 uploadImage，签名与 Toolbar 的 upload-image prop 对齐） */
function handleUpload(file: File, onProgress?: (percent: number) => void): Promise<string> {
  return uploadFile(file, onProgress, true)
}

/**
 * 拖入的图片上传到服务器后，按释放位置依次插入；复用上传校验并统一持有进度浮层防闪烁。
 */
async function uploadDroppedImages(files: File[], pos: number): Promise<void> {
  const ed = editor.value
  if (!ed || !files.length) return

  // 整体预校验：多图拖入时避免前几张已插入、后一张超限导致半途中断
  const oversized = files.find((file) => file.size / 1024 / 1024 >= props.imageMaxSizeMB)
  if (oversized) {
    message.error(`图片大小不能超过 ${props.imageMaxSizeMB}MB！`)
    return
  }

  // 批量上传期间统一持有浮层，避免每张之间 uploading 反复翻转造成闪烁
  uploading.value = true
  uploadPercent.value = 0
  try {
    let insertPos = pos
    for (const file of files) {
      const url = await uploadFile(file, undefined, false)
      ed.chain().focus().insertContentAt(insertPos, { type: 'image', attrs: { src: url } }).run()
      // insertContentAt 会把插入的图片设为 NodeSelection；用选区末尾作为下一张插入点，
      // 比 insertPos + 1 更可靠（空段落被块级图片替换时文档长度会变化）
      insertPos = ed.state.selection.to
    }
    message.success(files.length > 1 ? `已插入 ${files.length} 张图片` : '图片已插入')
  } catch (e) {
    message.error((e instanceof Error ? e.message : null) || '图片上传失败')
  } finally {
    uploading.value = false
    uploadPercent.value = 0
  }
}

/* ----------------------------- sanitize ----------------------------- */
/** 按 sanitize prop 决定是否净化（false 为逃生门：原样返回，完全跳过） */
function sanitizeIfEnabled(html: string): string {
  return props.sanitize ? sanitizeHtml(html) : html
}

const editor = useEditor({
  extensions: [
    ...createExtensions(props.placeholder, props.maxLength, props.imageAllowBase64),
    ...(props.extraExtensions ?? []),
  ],
  // 历史内容同样净化，避免旧的 javascript: 链接 / data URI 图片在下次编辑保存时被带回
  content: sanitizeIfEnabled(props.modelValue),
  editable: !props.disabled,
  editorProps: {
    attributes: {
      class: 'rte-prose',
      // contenteditable 区域的可访问名称：以占位文案作为提示，便于读屏用户识别编辑区
      'aria-label': props.placeholder,
      'aria-multiline': 'true',
    },
    // 粘贴 HTML 时先做 Word 清理，再叠加安全净化：既去掉内联样式/垃圾标签，也阻断脚本与危险 URL
    transformPastedHTML: (html) => (props.sanitize ? sanitizeHtml(cleanPastedHtml(html)) : html),
    // 拖入文件：图片走服务器上传并插到释放位置；非图片只提示，不让浏览器导航到该文件
    handleDrop: (view, event, _slice, moved) => {
      if (moved || props.disabled) return false
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!files.length) return false

      event.preventDefault()
      const images = files.filter(isImageFile)
      if (!images.length) {
        message.warning('仅支持拖入图片文件，文档请使用对应上传入口')
        return true
      }
      if (images.length < files.length) {
        message.warning('已忽略非图片文件，仅上传图片')
      }
      const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        ?? editor.value?.state.selection.to ?? 0
      void uploadDroppedImages(images, pos)
      return true
    },
  },
})

// v-model：编辑器变化时向上 emit；外部值变化时同步（避免回环）
watch(
  editor,
  (ed) => {
    if (!ed) return
    ed.on('update', () => emit('update:modelValue', ed.getHTML()))
  },
  { immediate: true },
)

/**
 * 最近一次由「源码模式」回写到父级的值。
 * 该值对应的文档已由 applySource 里的 setContent 建好，再走一遍下面的 watcher 就是重复解析
 * （源码含 schema 外标签时，原始源码必然 !== getHTML()，正好会命中那个分支）。
 */
let lastSourceEchoHtml = ''

watch(
  () => props.modelValue,
  (val) => {
    const ed = editor.value
    if (!ed) return
    // 父级这次变化就是刚刚源码回写的回声，编辑器内容已是同一份，跳过重复解析
    if (val === lastSourceEchoHtml) return
    if (val !== ed.getHTML()) ed.commands.setContent(sanitizeIfEnabled(val), { emitUpdate: false })
  },
)

watch(
  () => props.disabled,
  (d) => editor.value?.setEditable(!d),
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  mobileMedia?.removeEventListener('change', handleMobileMediaChange)
  mobileMedia = null
  window.removeEventListener('keydown', onFullscreenKeydown)
  editor.value?.destroy()
})

/* ----------------------------- 预览（内嵌弹窗，不再打开新页面） ----------------------------- */
const previewOpen = ref(false)
const previewHtml = ref('')
function handlePreview() {
  // 历史内容可能含不安全的原始 HTML，预览前再净化一次
  previewHtml.value = sanitizeIfEnabled(editor.value?.getHTML() ?? '')
  previewOpen.value = true
}

/* ----------------------------- 源码 ----------------------------- */
const sourceOpen = ref(false)
const sourceHtml = ref('')
function handleSource() {
  // 取 props.modelValue（即将被保存的那一份）而不是 editor.getHTML()：源码模式回写的是
  // 「用户手写的原始源码」，编辑器内是 Tiptap 规范化结果，含 schema 外标签时二者不同。
  // 用 getHTML() 会让「弹窗里看到的源码 ≠ 实际保存的源码」，且用户第二次打开不改动直接
  // 点确定时，会把上次手写的原始源码静默覆盖成规范化结果。父级值为空（新建未同步）时才回退。
  sourceHtml.value = props.modelValue || editor.value?.getHTML() || ''
  sourceOpen.value = true
}
function applySource() {
  const raw = sourceHtml.value
  // 源码模式保留自定义标签/内联样式，但先清掉脚本、事件属性和不安全 URL。
  // 回写净化后的 raw 而非 getHTML()：仍保持「弹窗里看到的源码 ≈ 保存的源码」口径，
  // 只剔除明确危险的内容，不让 Tiptap 的规范化结果悄悄替换用户手写的源码。
  const html = sanitizeIfEnabled(raw)
  if (props.sanitize && /<\s*(script|iframe|object|embed|svg)\b|\son[a-z]+\s*=|(javascript|vbscript):|url\s*\(/i.test(raw)) {
    message.warning('已移除不安全的标签或链接')
  }
  editor.value?.commands.setContent(html, { emitUpdate: false })
  // setContent 抑制了 update 事件，需手动回写 v-model，否则源码改动在保存时丢失
  lastSourceEchoHtml = html
  emit('update:modelValue', html)
  sourceOpen.value = false
}

/* ----------------------------- 帮助 ----------------------------- */
function handleHelp() {
  message.info('选中文字后使用工具栏格式化；图片可直接拖入编辑区上传，表格/图片/视频等通过工具栏插入；支持全屏与源码编辑。')
}

/* ----------------------------- 字数统计 ----------------------------- */
/** 字数统计（依赖 revision，事务时刷新） */
const charCount = computed(() => {
  void revision.value
  const ed = editor.value
  if (!ed) return 0
  const cc = (ed.storage as Record<string, any> | undefined)?.characterCount
  return typeof cc?.characters === 'function' ? (cc.characters() as number) : 0
})

/** 是否超过 maxLength 上限（超限标红） */
const isOverLimit = computed(() => !!props.maxLength && charCount.value > props.maxLength)

/* ----------------------------- 选区浮动工具条（BubbleMenu） -----------------------------
 * 选中文本时浮现紧凑胶囊形工具条，提供快捷格式按钮，交互对齐 tiptap-editor-vue3。
 * 通过 editor 的 transaction 事件递增 revision，强制按钮高亮状态随选区/格式变化重算
 * （与 Toolbar 的响应式方案一致）。 */
const revision = ref(0)
// 颜色面板展开状态；每次编辑器事务（选区变化 / 内容变更）即收起，避免浮层残留
const bubblePaletteOpen = ref(false)
// 图片尺寸面板的自定义宽度输入；选中图片时按当前 width 回填
const imageWidthInput = ref('')
/** 预设文字颜色（与 Toolbar 调色板风格一致） */
const TEXT_COLORS = [
  '#e11d48', '#f97316', '#eab308', '#22c55e',
  '#06b6d4', '#3b82f6', '#8b5cf6', '#111827',
]

watch(
  editor,
  (ed) => {
    if (!ed) return
    ed.on('transaction', () => { revision.value++ })
  },
  { immediate: true },
)

watch(revision, () => {
  bubblePaletteOpen.value = false
  // 选中图片时用当前宽度回填输入框；百分比等非 px 值留空，避免误判为像素
  const ed = editor.value
  if (!ed?.isActive('image')) return
  const width = ed.getAttributes('image').width
  imageWidthInput.value = typeof width === 'string' && /^\d+px$/.test(width) ? width.slice(0, -2) : ''
})

/**
 * 浮动工具条显示条件：文字选区显示格式工具，选中的图片显示尺寸工具。
 * 焦点在工具条内部（如宽度输入框）时保持浮现（view.hasFocus() || element.contains(activeElement)）；
 * 空光标与其它原子节点（video/pageBreak）不浮现。
 */
function bubbleShouldShow({
  editor: ed,
  from,
  to,
  element,
  view,
}: {
  editor: Editor
  from: number
  to: number
  element: HTMLElement
  view: { hasFocus(): boolean }
}): boolean {
  const hasFocus = view.hasFocus() || element.contains(document.activeElement)
  if (!hasFocus || !ed.isEditable || from === to) return false
  if (ed.isActive('image')) return true
  if (ed.isActive('video') || ed.isActive('pageBreak')) return false
  return true
}

/** 按钮高亮态（响应式依赖 revision，选区/格式变化即重算） */
const bubbleActive = computed(() => {
  void revision.value // 建立响应式依赖
  const ed = editor.value
  if (!ed) return { bold: false, italic: false, underline: false, strike: false, link: false, image: false }
  return {
    bold: ed.isActive('bold'),
    italic: ed.isActive('italic'),
    underline: ed.isActive('underline'),
    strike: ed.isActive('strike'),
    link: ed.isActive('link'),
    image: ed.isActive('image'),
  }
})

/** 当前选中图片的宽度值，用于预设按钮显示 is-active；无宽度视为原始尺寸 */
const selectedImageWidth = computed(() => {
  void revision.value
  const ed = editor.value
  if (!ed?.isActive('image')) return ''
  const width = ed.getAttributes('image').width
  return typeof width === 'string' ? width : ''
})

function toggleBold() { editor.value?.chain().focus().toggleBold().run() }
function toggleItalic() { editor.value?.chain().focus().toggleItalic().run() }
function toggleUnderline() { editor.value?.chain().focus().toggleUnderline().run() }
function toggleStrike() { editor.value?.chain().focus().toggleStrike().run() }

/** 链接：用 window.prompt 取 URL；留空则取消链接 */
function onLink() {
  const ed = editor.value
  if (!ed) return
  const previousUrl = (ed.getAttributes('link').href as string) || ''
  const url = window.prompt('请输入链接地址（留空则取消链接）', previousUrl || 'https://')
  if (url === null) return // 用户取消
  const trimmed = url.trim()
  if (!trimmed) {
    ed.chain().focus().extendMarkRange('link').unsetLink().run()
    return
  }
  ed.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run()
}

/** 文字颜色：编辑器 setColor 命令 */
function applyColor(color: string) {
  editor.value?.chain().focus().setColor(color).run()
  bubblePaletteOpen.value = false
}

/** 清除文字颜色：unsetColor 命令 */
function clearColor() {
  editor.value?.chain().focus().unsetColor().run()
  bubblePaletteOpen.value = false
}

/* ----------------------------- 图片尺寸工具条 ----------------------------- */

/** 设置选中图片宽度：传 null 恢复原始尺寸；高度由 CSS auto 按比例计算 */
function setImageWidth(width: string | null) {
  const ed = editor.value
  if (!ed?.isActive('image')) return
  ed.chain().focus().updateAttributes('image', { width }).run()
  if (!width || !/^\d+px$/.test(width)) imageWidthInput.value = ''
}

/** 应用自定义像素宽度：限制 100–750 整数（机构端口径），非法输入 warning */
function applyCustomImageWidth() {
  const raw = imageWidthInput.value.trim()
  if (!raw) {
    setImageWidth(null)
    return
  }
  const pixels = Number(raw)
  if (!Number.isInteger(pixels) || pixels < 100 || pixels > 750) {
    message.warning('图片宽度需为 100–750 之间的整数')
    return
  }
  setImageWidth(`${pixels}px`)
}

/** 删除当前选中的图片；气泡按钮 @mousedown.prevent 保留选区，focus().deleteSelection() 能准确删除目标 */
function deleteSelectedImage() {
  const ed = editor.value
  if (!ed?.isActive('image')) return
  ed.chain().focus().deleteSelection().run()
  message.info('已删除图片，可按 Ctrl+Z 撤销')
}
</script>

<style lang="scss" scoped>
.rich-text-editor {
  position: relative;
  display: flex;
  flex-direction: column;
  border: 1px solid hsl(var(--border));
  border-radius: 6px;
  overflow: hidden;
  background: hsl(var(--background));
  transition: border-color 0.3s;

  .rte-img-tip {
    margin-top: 8px;
    font-size: 12px;
    line-height: 1.4;
    color: hsl(var(--muted-foreground));
    flex-shrink: 0; /* 提示条固定高度，不被压缩（updateBodyHeight 按其外高扣减） */
  }

  &:hover {
    border-color: hsl(var(--primary) / 0.5);
  }
  /* 文件拖入时高亮边框，明确告诉用户这里是图片上传的投放区 */
  &.is-drag-over {
    border-color: hsl(var(--primary));
    box-shadow: 0 0 0 2px hsl(var(--primary) / 0.18);
  }
  &.is-disabled {
    background-color: hsl(var(--muted));
    cursor: not-allowed;
  }

  &.is-flex-height {
    display: flex;
    flex-direction: column;
    min-height: 240px; /* 兜底：父链未正确约束高度时仍保有一个可滚动的最小高度，避免塌缩为 0 或撑爆整页 */
  }

  &.is-auto-height {
    height: auto;
    min-height: 240px;
    display: flex;
    flex-direction: column;
  }

  &.is-fullscreen {
    position: fixed;
    inset: 0;
    /* 高于 antd 默认浮层（Modal/Drawer 1000、Message 1010），
       低于工具栏 Popover/Tooltip，避免全屏后弹层被遮挡 */
    z-index: 1020;
    border-radius: 0;
    border: none;
    /* 自洽铺满视口：显式 flex 列布局，覆盖调用方可能传入的内联 height（如 height="100%"） */
    display: flex;
    flex-direction: column;
    width: 100% !important;
    height: 100% !important;
    max-height: none !important;
    overflow: hidden;

    .rte-body {
      /* 全屏时编辑区填满视口（减工具栏固定高度），内部滚动，不受非全屏 70vh 兜底影响 */
      flex: 1 1 auto;
      min-height: 0;
      max-height: none;
    }
  }
}

.rte-toolbar-wrap {
  flex-shrink: 0; /* 工具栏固定高度，不被压缩；编辑区独占剩余空间 */
}

.rte-body {
  flex: 1; /* 填充 wrapper 剩余空间（wrapper 已有确定高度：固定值或 100%） */
  min-height: 0; /* 滚动关键：允许收缩才会触发 overflow 滚动而非被内容撑开 */
  overflow-y: auto;
  overflow-x: hidden; /* 内容区不出现横向滚动条（长文本已通过 word-break 自动换行） */
  overscroll-behavior: contain; /* 滚动到底不向外层容器冒泡 */
  background: hsl(var(--background));

  :deep(.rte-prose-host) {
    min-height: 100%;
  }
  :deep(.ProseMirror) {
    min-height: 100%;
  }
}

/* 字数统计状态栏（CharacterCount 扩展数据）：常驻显示在编辑区下方 */
.rte-statusbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 4px 10px;
  border-top: 1px solid hsl(var(--border));
  background: hsl(var(--muted));
  color: hsl(var(--muted-foreground));
  font-size: 12px;
}
.rte-statusbar-count {
  &.is-over {
    /* 库主题未提供 destructive 令牌，这里用通用红色示警 */
    color: hsl(0 72% 51%);
    font-weight: 600;
  }
}

/*
  图片上传进度浮层：绝对定位浮在编辑区底部上方。
  ⚠️ 必须用绝对定位（而非参与 flex 流）——本组件高度固定 + overflow: hidden，
  新增流内元素会顶破 height（需同步改 updateBodyHeight 的高度扣减），浮层可完全规避。
*/
.rte-upload-mask {
  position: absolute;
  left: 50%;
  bottom: 40px;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 80%;
  padding: 6px 14px;
  border: 1px solid hsl(var(--border));
  border-radius: 999px;
  background: hsl(var(--background) / 0.95);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  color: hsl(var(--muted-foreground));
  font-size: 12px;
  line-height: 1.4;
}
.rte-upload-progress {
  width: 80px;
  margin: 0;
}
.rte-upload-text {
  white-space: nowrap;
}

.rte-source-textarea {
  width: 100%;
  height: 420px;
  font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', monospace;
  font-size: 13px;
  line-height: 1.6;
  padding: 10px 12px;
  border-radius: 4px;
  border: 1px solid hsl(var(--border));
  background: hsl(var(--background));
  color: hsl(var(--foreground));
  outline: none;
  resize: none;
  &:focus {
    border-color: hsl(var(--primary));
  }
}
.rte-preview-body {
  max-height: 68vh;
  overflow-y: auto;
  overflow-x: hidden;
  border-radius: 4px;
  background: hsl(var(--background));
  /* 复用全局 .rte-prose 的排版与表格样式，保证预览与编辑器渲染完全一致 */
}

/* 高度兜底：仅在「非自动高度、非全屏」模式下限制编辑区最大高度。
   当调用方传 height="100%" 且父链未正确约束高度时，.rte-body 的 flex:1 会把编辑器
   撑满整页（撑爆视口）；此处用 max-height 兜底，编辑区超界即内部滚动。
   自动高度（auto）模式编辑区随内容增长由外层滚动，全屏模式有独立高度处理，均不受影响。 */
.rich-text-editor:not(.is-auto-height):not(.is-fullscreen) .rte-body {
  max-height: 70vh;
}

/* ----------------------------- 选区浮动工具条（BubbleMenu） ----------------------------- */
.rte-bubble {
  z-index: 20;
}
.rte-bubble-bar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border-radius: 999px; /* 胶囊形 */
  background: hsl(var(--background));
  border: 1px solid hsl(var(--border));
  box-shadow:
    0 6px 20px hsl(var(--foreground) / 0.12),
    0 2px 6px hsl(var(--foreground) / 0.08);
}
.rte-bubble-btn {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: hsl(var(--foreground));
  cursor: pointer;
  font-size: 15px;
  transition: background 0.15s, color 0.15s;

  &:hover {
    background: hsl(var(--muted) / 0.8);
  }
  &.is-active {
    background: hsl(var(--primary) / 0.16);
    color: hsl(var(--primary));
  }
}
.rte-bubble-sep {
  width: 1px;
  height: 18px;
  margin: 0 2px;
  background: hsl(var(--border));
}
/* 图片尺寸气泡：胶囊内排布尺寸预设、自定义输入与删除按钮 */
.rte-bubble-image-bar {
  gap: 4px;
  padding: 4px 8px;
}
.rte-bubble-text-btn {
  height: 26px;
  padding: 0 8px;
  box-sizing: border-box;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: hsl(var(--foreground));
  cursor: pointer;
  font-size: 12px;
  white-space: nowrap;
  transition: background 0.15s, color 0.15s;

  &:hover {
    background: hsl(var(--muted) / 0.8);
  }
  &.is-active {
    background: hsl(var(--primary) / 0.16);
    color: hsl(var(--primary));
  }
  /* 删除用通用红色示警（与状态栏超限色一致，库主题无 destructive 令牌） */
  &--danger {
    color: hsl(0 72% 51%);

    &:hover {
      background: hsl(0 72% 51% / 0.12);
    }
  }
}
.rte-bubble-width-input {
  width: 72px;
  height: 26px;
  padding: 0 6px;
  box-sizing: border-box;
  border: 1px solid hsl(var(--border));
  border-radius: 6px;
  background: hsl(var(--background));
  color: hsl(var(--foreground));
  font-size: 12px;
  outline: none;

  &:focus {
    border-color: hsl(var(--primary));
  }
}
.rte-bubble-color {
  position: relative;
}
.rte-bubble-palette {
  position: absolute;
  top: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
  padding: 8px;
  border-radius: 10px;
  background: hsl(var(--background));
  border: 1px solid hsl(var(--border));
  box-shadow: 0 6px 20px hsl(var(--foreground) / 0.12);
  z-index: 30;
}
.rte-bubble-swatch {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  border: 1px solid hsl(var(--border));
  cursor: pointer;
  padding: 0;
  transition: transform 0.15s;

  &:hover {
    transform: scale(1.12);
  }
}
.rte-bubble-swatch-clear {
  grid-column: 1 / -1;
  height: 26px;
  border: 1px solid hsl(var(--border));
  border-radius: 6px;
  background: hsl(var(--muted) / 0.5);
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font-size: 12px;

  &:hover {
    background: hsl(var(--muted) / 0.9);
  }
}
</style>

<style lang="scss">
@use './components/rich-text/editor-content.scss';
</style>
