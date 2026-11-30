<template>
  <div
    class="rte-toolbar"
    :class="{ 'rte-toolbar--sliding': props.toolbarMode === 'sliding' }"
    role="toolbar"
    aria-label="富文本工具栏"
  >
    <!-- 工具栏按钮组 -->
    <template v-for="(group, gi) in buttons" :key="gi">
      <a-divider v-if="gi > 0" type="vertical" />
      <a-space :size="2">
        <template v-for="key in group" :key="key">
          <component :is="renderControl(key)" />
        </template>
      </a-space>
    </template>
  </div>

  <!-- 图片插入模态框：放模板中稳定渲染，避免 render function 每次重建导致 Tabs 内容丢失 -->
  <Teleport to="body">
    <a-modal
      v-model:open="imageModalOpen"
      title="插入图片"
      :width="520"
      ok-text="插入"
      cancel-text="取消"
      :confirm-loading="imageUploading"
      @ok="insertImageViaModal"
      @cancel="closeImageModal"
    >
      <a-tabs v-model:activeKey="imageActiveTab">
        <!-- Tab 1: 链接 URL -->
        <a-tab-pane key="url" tab="链接 URL">
          <div class="rte-img-tab">
            <a-input
              v-model:value="imageUrl"
              placeholder="请输入图片地址（http(s)://...）"
            />
          </div>
        </a-tab-pane>

        <!-- Tab 2: 本地 Base64（imageAllowBase64=false 时不渲染，统一走服务器上传） -->
        <a-tab-pane v-if="props.imageAllowBase64" key="base64" tab="本地上传">
          <div class="rte-img-tab">
            <a-upload-dragger
              class="rte-img-dragger"
              :before-upload="() => false"
              :show-upload-list="false"
              accept="image/*"
              @change="onBase64Change"
            >
              <p class="ant-upload-drag-icon">
                <inbox-outlined />
              </p>
              <p class="ant-upload-text">点击或拖拽图片到此处</p>
              <p class="ant-upload-hint">支持 jpg / png / gif 等图片格式（不依赖服务器）</p>
            </a-upload-dragger>
            <span class="rte-img-filename">{{ imageBase64Name || '未选择文件' }}</span>
            <img
              v-if="imageBase64Preview"
              class="rte-img-preview"
              :src="imageBase64Preview"
              alt="preview"
            />
          </div>
        </a-tab-pane>

        <!-- Tab 3: 服务器上传 -->
        <a-tab-pane key="server" tab="服务器上传">
          <div class="rte-img-tab">
            <a-upload-dragger
              class="rte-img-dragger"
              :custom-request="onServerUpload"
              :show-upload-list="false"
              accept="image/*"
            >
              <p class="ant-upload-drag-icon">
                <inbox-outlined />
              </p>
              <p class="ant-upload-text">点击或拖拽图片上传</p>
              <p class="ant-upload-hint">上传到服务器后插入（需调用方配置 uploadImage）</p>
            </a-upload-dragger>
            <!-- H3 真实上传进度：仅当调用方通过 onProgress 上报过进度才渲染进度条；
                 拿不到进度（回调从未被调用）时仅显示下方"上传中..."文案，而非假的 0% -->
            <a-progress
              v-if="imageUploading && uploadPercent !== null"
              :percent="uploadPercent"
              status="active"
              size="small"
            />
            <span class="rte-img-filename">
              {{ imageServerName || (imageUploading ? (uploadPercent !== null ? `上传中 ${uploadPercent}%` : '上传中...') : '未选择文件') }}
            </span>
            <img
              v-if="imageServerUrl"
              class="rte-img-preview"
              :src="imageServerUrl"
              alt="preview"
            />
          </div>
        </a-tab-pane>
      </a-tabs>
    </a-modal>
  </Teleport>
</template>

<script setup lang="ts">
import { h, ref, onMounted, onBeforeUnmount, type VNode } from 'vue'
import {
  Button,
  Tooltip,
  Popover,
  Select,
  Input,
  Modal,
  Tabs,
  message,
} from 'ant-design-vue'
import {
  UndoOutlined,
  RedoOutlined,
  BoldOutlined,
  ItalicOutlined,
  UnderlineOutlined,
  StrikethroughOutlined,
  FontColorsOutlined,
  BgColorsOutlined,
  AlignLeftOutlined,
  AlignCenterOutlined,
  AlignRightOutlined,
  UnorderedListOutlined,
  OrderedListOutlined,
  LinkOutlined,
  PictureOutlined,
  TableOutlined,
  CodeOutlined,
  MinusOutlined,
  ClearOutlined,
  CalendarOutlined,
  SmileOutlined,
  SearchOutlined,
  EyeOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  CodeSandboxOutlined,
  QuestionCircleOutlined,
  VideoCameraOutlined,
  AppstoreOutlined,
  BlockOutlined,
  CaretDownOutlined,
  InboxOutlined,
  FontSizeOutlined,
  PushpinOutlined,
  VerticalLeftOutlined,
  VerticalRightOutlined,
  ScissorOutlined,
  FileTextOutlined,
} from '@ant-design/icons-vue'
import type { Editor } from '@tiptap/vue-3'
import type { RteButton } from '../../config/richTextPresets'
import { sanitizeMediaUrl } from '../../utils/sanitize'

interface Props {
  editor: Editor
  buttons: RteButton[][]
  /** 工具栏模式：'wrap'(换行) | 'sliding'(单行横向滚动) | 'floating'(浮动，类型保留、后续实现) */
  toolbarMode?: 'sliding' | 'wrap' | 'floating'
  /** 图片上传：onProgress 为可选进度回调（0-100），由调用方在上传过程中按需调用；
   *  未被调用时工具栏不显示进度条，仅显示"上传中..."文案 */
  uploadImage: (file: File, onProgress?: (percent: number) => void) => Promise<string>
  /** 图片插入交互：'modal'（Modal+Tabs 弹窗，默认）| 'popover'（按钮下方轻量面板：本地直传+链接，无 Base64）。
   *  popover 形态对齐轻量后台场景：上传无弹窗打断，进度反馈走编辑区浮层 */
  imageInsertMode?: 'modal' | 'popover'
  /** 是否允许 Base64 图片：false 时 modal 模式不渲染"本地上传(Base64)"tab（与 imageAllowBase64=false 语义一致） */
  imageAllowBase64?: boolean
  /** 内容模板预设：一键插入预置 HTML 片段；不传则工具栏不渲染"内容模板"按钮 */
  templates?: { name: string; html: string }[]
  isFullscreen?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  toolbarMode: 'wrap',
  imageInsertMode: 'modal',
  imageAllowBase64: true,
})

const emit = defineEmits<{
  (e: 'fullscreen'): void
  (e: 'preview'): void
  (e: 'source'): void
  (e: 'help'): void
}>()

// 编辑器事务触发重渲染
const revision = ref(0)
let txHandler: (() => void) | null = null

onMounted(() => {
  if (props.editor) {
    txHandler = () => { revision.value++ }
    props.editor.on('transaction', txHandler)
  }
})

onBeforeUnmount(() => {
  if (txHandler && props.editor) {
    props.editor.off('transaction', txHandler)
  }
})

// 常量
const FONT_FAMILIES = [
  { label: '字体', value: '' },
  { label: '微软雅黑', value: "'Microsoft YaHei','PingFang SC',sans-serif" },
  { label: '宋体', value: "'SimSun',serif" },
  { label: '黑体', value: "'SimHei',sans-serif" },
  { label: '楷体', value: "'KaiTi',serif" },
  { label: '苹方', value: "'PingFang SC',sans-serif" },
  { label: 'Arial', value: 'Arial,sans-serif' },
]
const FONT_SIZES = [
  { label: '字号', value: '' },
  ...['12px', '14px', '16px', '18px', '20px', '24px', '28px', '32px'].map(s => ({ label: s, value: s })),
]
const LINE_HEIGHTS = [
  { label: '行高', value: '' },
  ...['1', '1.2', '1.4', '1.6', '1.8', '2', '2.4', '3'].map(s => ({ label: s, value: s })),
]
const HEADING_OPTIONS = [
  { label: '正文', value: 'paragraph', size: '' },
  { label: '标题 1', value: 'h1', size: '22px' },
  { label: '标题 2', value: 'h2', size: '18px' },
  { label: '标题 3', value: 'h3', size: '16px' },
  { label: '标题 4', value: 'h4', size: '15px' },
  { label: '标题 5', value: 'h5', size: '14px' },
  { label: '标题 6', value: 'h6', size: '12px' },
]
/** 调色板：Toolbar 内部唯一色板来源（色点面板共用）。
 *  与 RichTextEditor 气泡菜单 TEXT_COLORS 保持风格一致，避免两套漂移。
 *  命名 RTE_COLOR_PALETTE 以便后续统一导出（全局共享由 presets 层决定）。 */
const RTE_COLOR_PALETTE = [
  '#1f2329', '#4e5969', '#d4380d', '#cf1322', '#d46b08', '#d48806',
  '#389e0d', '#08979c', '#1677ff', '#531dab', '#c41d7f', '#ffffff',
  '#f5f7fa', '#fff1f0', '#fff7e6', '#f6ffed', '#e6f4ff', '#f9f0ff',
]
const EMOJIS = ['😀', '😁', '😂', '🤣', '😊', '😍', '😘', '🤔', '😎', '😭', '👍', '👎', '👏', '🙏', '💪', '🎉', '❤️', '🔥', '⭐', '✅', '❌', '⚡', '🌟', '💡']
const CHARS = ['\u00A9', '\u00AE', '\u2122', '\u00A7', '\u00B6', '\u2022', '\u2014', '\u2013', '\u2026', '\u201C', '\u201D', '\u2018', '\u2019', '\u00AB', '\u00BB', '\u00B1', '\u00D7', '\u00F7', '\u2260', '\u2264', '\u2265', '\u20AC', '\u00A3', '\u00A5', '\u00B0', '\u00B2', '\u00B3', '\u00BD', '\u00BC', '\u00BE']

/* ----------------------------- 图片插入模态框（Tab：链接 / 本地 Base64 / 服务器） ----------------------------- */
/** 借鉴 tiptap-ant-design-vue 的统一图片插入交互：点击图片按钮弹出 Tab 式对话框，
 *  支持「图片链接 / 本地上传(Base64) / 上传到服务器」三种插入方式。 */
type ImageTabKey = 'url' | 'base64' | 'server'

const imageModalOpen = ref(false)
const imageActiveTab = ref<ImageTabKey>('url')
const imageUrl = ref('') // 链接 URL
const imageBase64Preview = ref('') // 本地文件读出的 base64 dataURL
const imageBase64Name = ref('') // 本地文件名
const imageServerUrl = ref('') // 服务器上传后返回的 url
const imageServerName = ref('') // 服务器文件名
const imageUploading = ref(false) // 服务器上传中
const uploadPercent = ref<number | null>(null) // H3 真实上传进度：null 表示调用方从未上报进度

/** 打开模态框并清空历史输入 */
function openImageModal() {
  imageUrl.value = ''
  imageActiveTab.value = 'url'
  imageBase64Preview.value = ''
  imageBase64Name.value = ''
  imageServerUrl.value = ''
  imageServerName.value = ''
  imageUploading.value = false
  uploadPercent.value = null
  imageModalOpen.value = true
}

/** 关闭模态框并清空输入 */
function closeImageModal() {
  imageModalOpen.value = false
  imageUrl.value = ''
  imageActiveTab.value = 'url'
  imageBase64Preview.value = ''
  imageBase64Name.value = ''
  imageServerUrl.value = ''
  imageServerName.value = ''
}

/** 本地文件 -> FileReader -> base64 dataURL（不走服务器，离线可用）。
 *  由 a-upload-dragger 的 @change 触发：beforeUpload 返回 false 阻止自动上传，
 *  antd 仍会触发 change 且 info.file 即为原始 File（此时 originFileObj 为空，
 *  故用 file.originFileObj || file 兜底取真实文件对象）。 */
function onBase64Change(info: any) {
  const file = (info?.file?.originFileObj as File | undefined) || (info?.file as File | undefined)
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    imageBase64Preview.value = reader.result as string
    imageBase64Name.value = file.name
  }
  reader.onerror = () => message.error('图片读取失败')
  reader.readAsDataURL(file)
}

/** 服务器上传：通过 a-upload-dragger 的 customRequest 复用现有 props.uploadImage
 *  （由 RichTextEditor 注入，调用方自行实现 token/baseURL/域名拼接）。
 *  H3：向调用方传入 onProgress 进度回调（percent 0-100），
 *  调用方在上传（如 XHR onUploadProgress）中调用即可驱动真实进度条；
 *  回调从未被调用时 uploadPercent 保持 null，UI 退化为"上传中..."文案而非假 0%。 */
async function onServerUpload(options: any) {
  const file: File = options.file as File
  if (!file) return
  imageUploading.value = true
  imageServerUrl.value = ''
  uploadPercent.value = null
  const onProgress = (percent: number) => {
    uploadPercent.value = Math.max(0, Math.min(100, Math.round(percent)))
  }
  try {
    const url = await props.uploadImage(file, onProgress)
    imageServerUrl.value = url
    imageServerName.value = file.name
    options.onSuccess?.(url, file)
  } catch (e: any) {
    message.error(e?.message || '图片上传失败')
    options.onError?.(e)
  } finally {
    imageUploading.value = false
  }
}

/** 根据当前 Tab 把图片插入编辑器；返回 false 阻止 antd Modal 在校验失败时自动关闭 */
function insertImageViaModal(): boolean {
  const ed = props.editor
  try {
    if (imageActiveTab.value === 'url') {
      const trimmed = imageUrl.value.trim()
      if (!trimmed) {
        message.warning('请输入图片链接')
        return false
      }
      // M4：URL 过媒体白名单（http(s)/相对路径），杜绝 data: / javascript: 图片进入文档
      const safeUrl = sanitizeMediaUrl(trimmed, 'media')
      if (!safeUrl) {
        message.warning('图片链接仅支持 http(s) 地址或相对路径')
        return false
      }
      ed.chain().focus().setImage({ src: safeUrl }).run()
    } else if (imageActiveTab.value === 'base64') {
      if (!imageBase64Preview.value) {
        message.warning('请选择本地图片')
        return false
      }
      ed.chain().focus().setImage({ src: imageBase64Preview.value }).run()
    } else {
      if (!imageServerUrl.value) {
        message.warning('请先上传图片')
        return false
      }
      // 服务器返回的 URL 同样过媒体白名单，防止异常返回值注入危险协议
      const safeUrl = sanitizeMediaUrl(imageServerUrl.value, 'media')
      if (!safeUrl) {
        message.warning('上传返回的图片地址不合法')
        return false
      }
      ed.chain().focus().setImage({ src: safeUrl }).run()
    }
    closeImageModal()
    return true
  } catch (e: any) {
    message.error(e?.message || '图片插入失败')
    return false
  }
}


// 工具函数：创建按钮
function createBtn(
  icon: any,
  onClick: () => void,
  opts: { active?: boolean; disabled?: boolean; title?: string } = {}
): VNode {
  return h(
    Tooltip,
    { title: opts.title, placement: 'top', mouseEnterDelay: 0 },
    {
      default: () =>
        h(
          Button,
          {
            type: 'text',
            size: 'small',
            class: ['rte-btn', { 'is-active': opts.active }],
            disabled: opts.disabled,
            // M7 无障碍：图标按钮补充 aria-label（读屏可感知按钮用途）
            'aria-label': opts.title,
            onClick,
          },
          { default: () => h(icon) }
        ),
    }
  )
}

// 渲染控制函数
function renderControl(key: RteButton): VNode {
  const ed = props.editor
  // 读取 revision 建立响应式依赖
  void revision.value

  switch (key) {
    case 'undo':
      return createBtn(UndoOutlined, () => ed.chain().focus().undo().run(), {
        disabled: !ed.can().undo(),
        title: '撤销',
      })
    case 'redo':
      return createBtn(RedoOutlined, () => ed.chain().focus().redo().run(), {
        disabled: !ed.can().redo(),
        title: '重做',
      })
    case 'bold':
      return createBtn(BoldOutlined, () => ed.chain().focus().toggleBold().run(), {
        active: ed.isActive('bold'),
        title: '加粗',
      })
    case 'italic':
      return createBtn(ItalicOutlined, () => ed.chain().focus().toggleItalic().run(), {
        active: ed.isActive('italic'),
        title: '斜体',
      })
    case 'underline':
      return createBtn(UnderlineOutlined, () => ed.chain().focus().toggleUnderline().run(), {
        active: ed.isActive('underline'),
        title: '下划线',
      })
    case 'strike':
      return createBtn(StrikethroughOutlined, () => ed.chain().focus().toggleStrike().run(), {
        active: ed.isActive('strike'),
        title: '删除线',
      })
    case 'blockquote':
      return createBtn(BlockOutlined, () => ed.chain().focus().toggleBlockquote().run(), {
        active: ed.isActive('blockquote'),
        title: '引用',
      })
    case 'bulletList':
      return createBtn(UnorderedListOutlined, () => ed.chain().focus().toggleBulletList().run(), {
        active: ed.isActive('bulletList'),
        title: '无序列表',
      })
    case 'orderedList':
      return createBtn(OrderedListOutlined, () => ed.chain().focus().toggleOrderedList().run(), {
        active: ed.isActive('orderedList'),
        title: '有序列表',
      })
    case 'codeBlock':
      return createBtn(CodeOutlined, () => ed.chain().focus().toggleCodeBlock().run(), {
        active: ed.isActive('codeBlock'),
        title: '代码块',
      })
    case 'horizontalRule':
      return createBtn(MinusOutlined, () => ed.chain().focus().setHorizontalRule().run(), {
        title: '分割线',
      })
    case 'clearFormat':
      return createBtn(ClearOutlined, () => ed.chain().focus().unsetAllMarks().clearNodes().run(), {
        title: '清除格式',
      })
    case 'insertDate':
      return createBtn(CalendarOutlined, () => {
        const d = new Date()
        const txt = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        ed.chain().focus().insertContent(txt).run()
      }, { title: '插入日期' })
    case 'alignLeft':
      return createBtn(AlignLeftOutlined, () => ed.chain().focus().setTextAlign('left').run(), {
        active: ed.isActive({ textAlign: 'left' }),
        title: '左对齐',
      })
    case 'alignCenter':
      return createBtn(AlignCenterOutlined, () => ed.chain().focus().setTextAlign('center').run(), {
        active: ed.isActive({ textAlign: 'center' }),
        title: '居中',
      })
    case 'alignRight':
      return createBtn(AlignRightOutlined, () => ed.chain().focus().setTextAlign('right').run(), {
        active: ed.isActive({ textAlign: 'right' }),
        title: '右对齐',
      })
    case 'alignJustify':
      return createBtn(AlignLeftOutlined, () => ed.chain().focus().setTextAlign('justify').run(), {
        active: ed.isActive({ textAlign: 'justify' }),
        title: '两端对齐',
      })
    case 'heading':
      return renderHeadingControl()
    case 'paragraph':
      // L1：正文按钮（标题下拉已含"正文"选项，此按钮为快捷入口）
      return createBtn(FontSizeOutlined, () => ed.chain().focus().setParagraph().run(), {
        title: '正文',
      })
    case 'outdent':
      // L1：减少缩进 = 列表项提升，can() 提供禁用态
      return createBtn(VerticalLeftOutlined, () => ed.chain().focus().liftListItem('listItem').run(), {
        disabled: !ed.can().liftListItem('listItem'),
        title: '减少缩进',
      })
    case 'indent':
      // L1：增加缩进 = 列表项下沉，can() 提供禁用态
      return createBtn(VerticalRightOutlined, () => ed.chain().focus().sinkListItem('listItem').run(), {
        disabled: !ed.can().sinkListItem('listItem'),
        title: '增加缩进',
      })
    case 'pageBreak':
      // L1：插入分页符
      return createBtn(ScissorOutlined, () => ed.chain().focus().setPageBreak().run(), {
        title: '插入分页符',
      })
    case 'anchor':
      // L1：锚点面板（库已内置 Anchor 扩展：setAnchor / unsetAnchor）
      return renderAnchorControl()
    case 'template' as RteButton:
      // L2：内容模板按钮——templates prop 未传时不渲染（渐进增强）。
      // 注意：'template' 暂未列入 richTextPresets 的 RteButton 联合类型，
      // 此处局部断言兼容，待 presets 层补充类型后可去掉断言。
      return props.templates?.length ? renderTemplateControl() : h('span')
    case 'color':
      return renderColorControl('color')
    case 'backgroundColor':
      return renderColorControl('backgroundColor')
    case 'fontFamily':
      return renderSelectControl('字体', FONT_FAMILIES, ed.getAttributes('textStyle').fontFamily || '', (v) => {
        if (!v) ed.chain().focus().unsetFontFamily().run()
        else ed.chain().focus().setFontFamily(v).run()
      })
    case 'fontSize':
      return renderSelectControl('字号', FONT_SIZES, ed.getAttributes('textStyle').fontSize || '', (v) => {
        if (!v) ed.chain().focus().unsetFontSize().run()
        else ed.chain().focus().setFontSize(v).run()
      })
    case 'lineHeight':
      return renderSelectControl('行高', LINE_HEIGHTS, ed.getAttributes('paragraph').lineHeight || ed.getAttributes('heading').lineHeight || '', (v) => {
        if (!v) {
          if (ed.getAttributes('paragraph').lineHeight) ed.chain().focus().setParagraph().unsetLineHeight().run()
          else if (ed.getAttributes('heading').lineHeight) ed.chain().focus().unsetLineHeight().run()
        } else ed.chain().focus().setLineHeight(v).run()
      })
    case 'link':
      return renderLinkControl()
    case 'image':
      return renderImageControl()
    case 'video':
      return renderVideoControl()
    case 'table':
      return renderTableControl()
    case 'emoticon':
      return renderEmojiControl()
    case 'charmap':
      return renderCharMapControl()
    case 'searchReplace':
      return renderSearchControl()
    case 'preview':
      return createBtn(EyeOutlined, () => emit('preview'), { title: '预览' })
    case 'fullscreen':
      return createBtn(
        props.isFullscreen ? FullscreenExitOutlined : FullscreenOutlined,
        () => emit('fullscreen'),
        { title: props.isFullscreen ? '退出全屏' : '全屏' }
      )
    case 'source':
      return createBtn(CodeSandboxOutlined, () => emit('source'), { title: '查看源码' })
    case 'help':
      return createBtn(QuestionCircleOutlined, () => emit('help'), { title: '帮助' })
    default:
      return h('span')
  }
}

// 标题下拉
function renderHeadingControl(): VNode {
  const ed = props.editor
  const active = ed.isActive('heading') ? `h${ed.getAttributes('heading').level}` : 'paragraph'
  return h(
    Select as any,
    {
      value: active,
      size: 'small',
      style: 'width: 100px',
      options: HEADING_OPTIONS.map((o) => ({ label: o.label, value: o.value })),
      onChange: (v: string) => {
        if (v === 'paragraph') {
          ed.chain().focus().setParagraph().run()
        } else {
          ed.chain().focus().toggleHeading({ level: Number(v.replace('h', '')) as 1 | 2 | 3 | 4 | 5 | 6 }).run()
        }
      },
    },
    {
      suffixIcon: () => h(CaretDownOutlined),
    }
  )
}

// 下拉选择
function renderSelectControl(
  label: string,
  options: { label: string; value: string }[],
  value: string,
  onChange: (v: string) => void
): VNode {
  return h(
    Select as any,
    {
      value,
      size: 'small',
      style: 'width: 90px',
      placeholder: label,
      options,
      onChange,
    },
    {
      suffixIcon: () => h(CaretDownOutlined),
    }
  )
}

// 颜色控制
function renderColorControl(kind: 'color' | 'backgroundColor'): VNode {
  const ed = props.editor
  const cur = (ed.getAttributes('textStyle')[kind] as string) || ''
  const set = (c: string) =>
    kind === 'color'
      ? ed.chain().focus().setColor(c).run()
      : ed.chain().focus().setBackgroundColor(c).run()
  const unset = () =>
    kind === 'color' ? ed.chain().focus().unsetColor().run() : ed.chain().focus().unsetBackgroundColor().run()

  const icon = kind === 'color' ? FontColorsOutlined : BgColorsOutlined
  const title = kind === 'color' ? '文字颜色' : '背景颜色'

  const content = () =>
    h('div', { class: 'rte-color-panel' }, [
      h('div', { class: 'rte-color-grid' },
        RTE_COLOR_PALETTE.map((c) =>
          h('span', {
            class: ['rte-color-dot', { 'is-active': c === cur }],
            style: { background: c },
            // M7 无障碍：色点可聚焦、可键盘激活（Enter/Space）
            role: 'button',
            tabindex: 0,
            title: c,
            'aria-label': `设置颜色 ${c}`,
            'aria-pressed': c === cur,
            onClick: () => set(c),
            onKeydown: (ev: KeyboardEvent) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault()
                set(c)
              }
            },
          })
        )
      ),
      h('div', { class: 'rte-color-row' }, [
        h('input', {
          type: 'color',
          value: cur || '#000000',
          onInput: (ev: Event) => set((ev.target as HTMLInputElement).value),
        }),
        h(
          Button,
          { size: 'small', type: 'link', danger: true, onClick: unset },
          { default: () => '清除' }
        ),
      ]),
    ])

  return h(
    Popover,
    {
      trigger: 'click',
      placement: 'bottom',
      overlayClassName: 'rte-color-popover',
    },
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title, placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(
                Button,
                {
                  type: 'text',
                  size: 'small',
                  class: 'rte-btn',
                  style: { borderBottom: `2px solid ${cur || 'transparent'}` },
                },
                { default: () => h(icon) }
              ),
          }
        ),
    }
  )
}

// 链接控制
function renderLinkControl(): VNode {
  const ed = props.editor
  const url = ref((ed.getAttributes('link').href as string) || '')

  const content = () =>
    h('div', { class: 'rte-link-panel' }, [
      h(Input, {
        value: url.value,
        placeholder: '请输入链接地址',
        'onUpdate:value': (v: string) => { url.value = v },
      }),
      h('div', { class: 'rte-link-actions' }, [
        h(
          Button,
          {
            type: 'primary',
            size: 'small',
            onClick: () => {
              const trimmed = url.value.trim()
              if (trimmed) {
                // M4：链接 URL 过白名单（http(s)/mailto:/#/相对路径），杜绝 javascript: 等危险协议
                const safeUrl = sanitizeMediaUrl(trimmed, 'link')
                if (!safeUrl) {
                  message.warning('链接仅支持 http(s)、邮件地址或相对路径')
                  return
                }
                ed.chain().focus().extendMarkRange('link').setLink({ href: safeUrl }).run()
              } else {
                ed.chain().focus().extendMarkRange('link').unsetLink().run()
              }
            },
          },
          { default: () => '确定' }
        ),
        h(
          Button,
          { size: 'small', onClick: () => ed.chain().focus().extendMarkRange('link').unsetLink().run() },
          { default: () => '移除' }
        ),
      ]),
    ])

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom'},
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '链接', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(
                Button,
                {
                  type: 'text',
                  size: 'small',
                  class: ['rte-btn', { 'is-active': ed.isActive('link') }],
                },
                { default: () => h(LinkOutlined) }
              ),
          }
        ),
    }
  )
}

// 锚点控制（L1：库已内置 Anchor 扩展，提供设置/移除锚点面板）
function renderAnchorControl(): VNode {
  const ed = props.editor
  const id = ref((ed.getAttributes('anchor').id as string) || '')

  const content = () =>
    h('div', { class: 'rte-link-panel' }, [
      h(Input, {
        value: id.value,
        placeholder: '锚点名称（如 section-1）',
        'onUpdate:value': (v: string) => { id.value = v },
      }),
      h('div', { class: 'rte-link-actions' }, [
        h(
          Button,
          {
            type: 'primary',
            size: 'small',
            onClick: () => {
              const name = id.value.trim()
              if (name) {
                ed.chain().focus().setAnchor(name).run()
              } else {
                ed.chain().focus().unsetAnchor().run()
              }
            },
          },
          { default: () => '设置' }
        ),
        h(
          Button,
          { size: 'small', onClick: () => ed.chain().focus().unsetAnchor().run() },
          { default: () => '移除' }
        ),
      ]),
    ])

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom' },
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '锚点', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(
                Button,
                {
                  type: 'text',
                  size: 'small',
                  class: ['rte-btn', { 'is-active': ed.isActive('anchor') }],
                },
                { default: () => h(PushpinOutlined) }
              ),
          }
        ),
    }
  )
}

// 内容模板（L2：渲染调用方通过 templates prop 注入的预设 HTML，一键插入。
// 不内置任何业务模板内容；prop 不传或为空时按钮不渲染——渐进增强）
function renderTemplateControl(): VNode {
  const ed = props.editor
  const content = () =>
    h(
      'div',
      { class: 'rte-template-panel' },
      (props.templates ?? []).map((tpl) =>
        h(
          'button',
          {
            type: 'button',
            class: 'rte-template-item',
            onClick: () => {
              ed.chain().focus().insertContent(tpl.html).run()
              message.success(`已插入「${tpl.name}」，请按实际情况补全内容`)
            },
          },
          [h('span', { class: 'rte-template-label' }, tpl.name)]
        )
      )
    )

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom', overlayClassName: 'rte-template-popover' },
    {
      content,
      default: () =>
        h(
          Tooltip,
          { title: '内容模板', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(Button, { type: 'text', size: 'small', class: 'rte-btn', 'aria-label': '内容模板' }, { default: () => h(FileTextOutlined) }),
          }
        ),
    }
  )
}

// 图片控制：按 imageInsertMode 分流——'modal'（默认）打开统一图片插入模态框
// （链接 / 本地 Base64 / 服务器），'popover' 渲染轻量面板（本地直传 + 链接 URL，
// 对齐轻量后台场景，不提供 Base64：图片应走上传接口，Base64 内嵌会导致 HTML 体积膨胀）。
function renderImageControl(): VNode {
  return props.imageInsertMode === 'popover' ? renderImagePopover() : renderImageModalTrigger()
}

/** modal 模式触发按钮（原有行为） */
function renderImageModalTrigger(): VNode {
  return h(
    Tooltip,
    { title: '图片', placement: 'top', mouseEnterDelay: 0 },
    {
      default: () =>
        h(
          Button,
          {
            type: 'text',
            size: 'small',
            class: 'rte-btn',
            onClick: openImageModal,
          },
          { default: () => h(PictureOutlined) }
        ),
    }
  )
}

/** popover 模式：轻量插入面板（本地文件直传 + 链接 URL），形态对齐机构端实现 */
function renderImagePopover(): VNode {
  const ed = props.editor
  const url = ref('')
  const fileInput = ref<HTMLInputElement | null>(null)
  const uploading = ref(false)

  // 1. 本地文件上传：走 props.uploadImage 直传（进度反馈由 RichTextEditor 的编辑区浮层承担）
  const onFileChange = async (ev: Event) => {
    const f = (ev.target as HTMLInputElement).files?.[0]
    if (!f) return
    uploading.value = true
    try {
      const u = await props.uploadImage(f)
      ed.chain().focus().setImage({ src: u }).run()
    } catch (e: any) {
      message.error(e?.message || '图片上传失败')
    } finally {
      uploading.value = false
    }
    ;(ev.target as HTMLInputElement).value = ''
  }

  // 2. 链接 URL：过媒体白名单，杜绝 data URI / javascript: 图片进入文档
  const applyUrl = () => {
    const trimmed = url.value.trim()
    if (!trimmed) return
    const safeUrl = sanitizeMediaUrl(trimmed, 'media')
    if (!safeUrl) {
      message.warning('图片链接仅支持 http(s) 地址或相对路径')
      return
    }
    ed.chain().focus().setImage({ src: safeUrl }).run()
    url.value = ''
  }

  const content = () =>
    h('div', { class: 'rte-link-panel rte-img-pop-panel' }, [
      // 1. 本地文件上传
      h(
        Button,
        { type: 'primary', size: 'small', block: true, loading: uploading.value, onClick: () => fileInput.value?.click() },
        { default: () => '本地文件上传' }
      ),
      h('div', { class: 'rte-img-pop-divider' }, '或'),
      // 2. 链接 URL
      h(Input, {
        value: url.value,
        placeholder: '图片链接 URL',
        'onUpdate:value': (v: string) => { url.value = v },
        onPressEnter: applyUrl,
      }),
      h('div', { class: 'rte-link-actions' }, [
        h(Button, { type: 'primary', size: 'small', onClick: applyUrl }, { default: () => '插入链接图片' }),
      ]),
      h('input', {
        ref: fileInput,
        type: 'file',
        accept: 'image/*',
        style: 'display:none',
        onChange: onFileChange,
      }),
    ])

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom' },
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '图片', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(
                Button,
                { type: 'text', size: 'small', class: 'rte-btn' },
                { default: () => h(PictureOutlined) }
              ),
          }
        ),
    }
  )
}

// 视频控制
function renderVideoControl(): VNode {
  const ed = props.editor
  const src = ref('')

  const content = () =>
    h('div', { class: 'rte-link-panel' }, [
      h(Input, {
        value: src.value,
        placeholder: '视频地址 URL',
        'onUpdate:value': (v: string) => { src.value = v },
      }),
      h('div', { class: 'rte-link-actions' }, [
        h(
          Button,
          {
            type: 'primary',
            size: 'small',
            onClick: () => {
              const trimmed = src.value.trim()
              if (!trimmed) return
              // M4：视频 URL 过媒体白名单，杜绝 data: / javascript: 视频进入文档
              const safeUrl = sanitizeMediaUrl(trimmed, 'media')
              if (!safeUrl) {
                message.warning('视频链接仅支持 http(s) 地址或相对路径')
                return
              }
              ed.chain().focus().setVideo(safeUrl).run()
              src.value = ''
            },
          },
          { default: () => '插入视频' }
        ),
      ]),
    ])

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom'},
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '视频', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(Button, { type: 'text', size: 'small', class: 'rte-btn' }, { default: () => h(VideoCameraOutlined) }),
          }
        ),
    }
  )
}

// 表格控制：M3 光标在表格内时弹出【操作面板】（增删行列/合并拆分/删除表格），
// 否则弹出【插入选择器】。两种功能共用一个按钮，避免工具栏按钮动态增减导致换行跳动。
function renderTableControl(): VNode {
  const ed = props.editor
  const hoverRow = ref(-1)
  const hoverCol = ref(-1)
  // 弹出层实例：插入表格后通过其 expose 的 open 关闭，避免残留选择器叠加动画造成"抖动"
  const popRef = ref<any>(null)

  // M3：focus 不滚动（scrollIntoView: false），
  // 避免与 insertTable 内部的 scrollIntoView 叠加导致编辑区/页面多次滚动
  const insertTable = (rows: number, cols: number) => {
    ed.chain().focus(null, { scrollIntoView: false }).insertTable({ rows, cols, withHeaderRow: true }).run()
    // 插入成功后关闭弹出层
    if (popRef.value?.open) popRef.value.open.value = false
  }

  const insertPicker = () =>
    h('div', { class: 'rte-table-picker' }, [
      h(
        'div',
        { class: 'rte-table-grid' },
        Array.from({ length: 64 }, (_, i) => {
          const r = Math.floor(i / 8)
          const c = i % 8
          return h('span', {
            class: ['rte-grid-cell', { 'is-active': r <= hoverRow.value && c <= hoverCol.value }],
            // M7 无障碍：网格单元可聚焦、可键盘激活（Enter/Space）
            role: 'button',
            tabindex: 0,
            'aria-label': `插入 ${r + 1} × ${c + 1} 表格`,
            onMouseenter: () => {
              hoverRow.value = r
              hoverCol.value = c
            },
            onClick: () => insertTable(r + 1, c + 1),
            onKeydown: (ev: KeyboardEvent) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault()
                insertTable(r + 1, c + 1)
              }
            },
          })
        })
      ),
      h(
        'div',
        { class: 'rte-table-hint' },
        hoverRow.value >= 0 && hoverCol.value >= 0
          ? `${hoverRow.value + 1} × ${hoverCol.value + 1} 表格`
          : '选择表格大小'
      ),
    ])

  const opsItem = (label: string, action: () => void) =>
    h(Button, { size: 'small', class: 'rte-table-op-btn', onClick: action }, { default: () => label })

  const opsPanel = () =>
    h('div', { class: 'rte-table-ops-panel' }, [
      h('div', { class: 'rte-table-ops-row' }, [
        opsItem('上方插入行', () => ed.chain().focus().addRowBefore().run()),
        opsItem('下方插入行', () => ed.chain().focus().addRowAfter().run()),
      ]),
      h('div', { class: 'rte-table-ops-row' }, [
        opsItem('左侧插入列', () => ed.chain().focus().addColumnBefore().run()),
        opsItem('右侧插入列', () => ed.chain().focus().addColumnAfter().run()),
      ]),
      h('div', { class: 'rte-table-ops-row' }, [
        opsItem('删除行', () => ed.chain().focus().deleteRow().run()),
        opsItem('删除列', () => ed.chain().focus().deleteColumn().run()),
      ]),
      h('div', { class: 'rte-table-ops-row' }, [
        opsItem('合并单元格', () => ed.chain().focus().mergeCells().run()),
        opsItem('拆分单元格', () => ed.chain().focus().splitCell().run()),
      ]),
      h('div', { class: 'rte-table-ops-row' }, [
        opsItem('删除表格', () => ed.chain().focus().deleteTable().run()),
      ]),
    ])

  // M3：打开时实时判断——光标在表格内显示操作面板，否则显示插入选择器
  const content = () => (ed.isActive('table') ? opsPanel() : insertPicker())

  return h(
    Popover,
    {
      trigger: 'click',
      placement: 'bottom',
      overlayClassName: 'rte-table-popover',
      ref: (el: any) => { popRef.value = el },
    },
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '表格', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(Button, { type: 'text', size: 'small', class: 'rte-btn' }, { default: () => h(TableOutlined) }),
          }
        ),
    }
  )
}

// 表情控制
function renderEmojiControl(): VNode {
  const ed = props.editor

  const content = () =>
    h(
      'div',
      { class: 'rte-emoji-grid' },
      EMOJIS.map((em) =>
        h('span', {
          class: 'rte-emoji',
          // M7 无障碍：表情可聚焦、可键盘激活（Enter/Space）
          role: 'button',
          tabindex: 0,
          'aria-label': `插入表情 ${em}`,
          onClick: () => ed.chain().focus().insertContent(em).run(),
          onKeydown: (ev: KeyboardEvent) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              ed.chain().focus().insertContent(em).run()
            }
          },
        }, em)
      )
    )

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom'},
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '表情', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(Button, { type: 'text', size: 'small', class: 'rte-btn' }, { default: () => h(SmileOutlined) }),
          }
        ),
    }
  )
}

// 特殊字符控制
function renderCharMapControl(): VNode {
  const ed = props.editor

  const content = () =>
    h(
      'div',
      { class: 'rte-emoji-grid' },
      CHARS.map((c) =>
        h('span', {
          class: 'rte-emoji',
          // M7 无障碍：特殊字符可聚焦、可键盘激活（Enter/Space）
          role: 'button',
          tabindex: 0,
          'aria-label': `插入特殊字符 ${c}`,
          onClick: () => ed.chain().focus().insertContent(c).run(),
          onKeydown: (ev: KeyboardEvent) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault()
              ed.chain().focus().insertContent(c).run()
            }
          },
        }, c)
      )
    )

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom'},
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '特殊字符', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(Button, { type: 'text', size: 'small', class: 'rte-btn' }, { default: () => h(AppstoreOutlined) }),
          }
        ),
    }
  )
}

// 查找替换控制
function renderSearchControl(): VNode {
  const ed = props.editor
  const term = ref('')
  const repl = ref('')

  const content = () =>
    h('div', { class: 'rte-search-panel' }, [
      h(Input, {
        value: term.value,
        placeholder: '查找',
        'onUpdate:value': (v: string) => {
          term.value = v
          ed.commands.setSearchTerm(v)
        },
      }),
      h(Input, {
        value: repl.value,
        placeholder: '替换为',
        'onUpdate:value': (v: string) => { repl.value = v },
      }),
      h('div', { class: 'rte-link-actions' }, [
        h(
          Button,
          { size: 'small', onClick: () => ed.commands.replaceNext(repl.value) },
          { default: () => '替换下一处' }
        ),
        h(
          Button,
          { size: 'small', onClick: () => ed.commands.replaceAll(repl.value) },
          { default: () => '全部替换' }
        ),
      ]),
    ])

  return h(
    Popover,
    { trigger: 'click', placement: 'bottom'},
    {
      content: content,
      default: () =>
        h(
          Tooltip,
          { title: '查找替换', placement: 'top', mouseEnterDelay: 0 },
          {
            default: () =>
              h(Button, { type: 'text', size: 'small', class: 'rte-btn' }, { default: () => h(SearchOutlined) }),
          }
        ),
    }
  )
}
</script>

<style lang="scss">
.rte-toolbar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px;
  border-bottom: 1px solid hsl(var(--border) / 0.6);
  background: hsl(var(--muted) / 0.25);
}

// M2 sliding 模式：单行横向滚动，不换行；隐藏滚动条；子元素不收缩
.rte-toolbar--sliding {
  flex-wrap: nowrap;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  > * {
    flex-shrink: 0;
  }
}

.rte-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;

  &.is-active {
    background: hsl(var(--primary) / 0.14);
    color: hsl(var(--primary));
  }
}

// 颜色面板
.rte-color-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 180px;
}

.rte-color-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
}

.rte-color-dot {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  cursor: pointer;
  border: 1px solid hsl(var(--border));
  transition: transform 0.15s;

  &:hover {
    transform: scale(1.1);
  }

  &.is-active {
    outline: 2px solid hsl(var(--primary));
    outline-offset: 1px;
  }
}

.rte-color-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  input[type='color'] {
    width: 28px;
    height: 24px;
    border: none;
    background: none;
    cursor: pointer;
  }
}

// 链接/视频面板
.rte-link-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 220px;
}

.rte-link-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

// 图片 popover 轻量面板（imageInsertMode='popover'）
.rte-img-pop-divider {
  text-align: center;
  font-size: 12px;
  color: hsl(var(--muted-foreground, 220 9% 46%));
  line-height: 1;
}

// 表格选择器
.rte-table-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rte-table-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 2px;
}

.rte-grid-cell {
  width: 18px;
  height: 18px;
  border: 1px solid hsl(var(--border));
  border-radius: 2px;
  cursor: pointer;
  transition: background 0.1s;

  &:hover {
    background: hsl(var(--primary) / 0.2);
  }

  &.is-active {
    background: hsl(var(--primary) / 0.5);
    border-color: hsl(var(--primary));
  }
}

.rte-table-hint {
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  text-align: center;
}

// M3 表格操作面板（光标在表格内时显示）
.rte-table-ops-panel {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 200px;
}

.rte-table-ops-row {
  display: flex;
  gap: 6px;

  .rte-table-op-btn {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
  }
}

// 表情/特殊字符
.rte-emoji-grid {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 4px;
  max-width: 200px;
}

.rte-emoji {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 16px;
  transition: background 0.15s;

  &:hover {
    background: hsl(var(--muted) / 0.7);
  }
}

// 查找替换
.rte-search-panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 220px;
}

// L2 内容模板面板
.rte-template-panel {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 240px;
}

.rte-template-item {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 8px 10px;
  box-sizing: border-box;
  border: 1px solid hsl(var(--border));
  border-radius: 6px;
  background: hsl(var(--background));
  color: hsl(var(--foreground));
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;

  &:hover {
    border-color: hsl(var(--primary));
    background: hsl(var(--primary) / 0.06);
  }
}

.rte-template-label {
  font-size: 13px;
  font-weight: 600;
}

// 图片插入模态框（antd Modal teleport 到 body，故此处用全局选择器）
.rte-img-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 0;
}

.rte-img-filename {
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  word-break: break-all;
}

.rte-img-preview {
  max-width: 100%;
  max-height: 180px;
  border: 1px solid hsl(var(--border));
  border-radius: 4px;
  object-fit: contain;
  background: hsl(var(--muted) / 0.4);
}

// 拖拽上传区：紧凑、与模态框风格一致
.rte-img-dragger.ant-upload-dragger {
  margin: 0;
  padding: 14px 8px;

  .ant-upload-drag-icon {
    margin-bottom: 4px;
    font-size: 28px;
  }

  .ant-upload-text {
    font-size: 13px;
    margin: 0;
  }

  .ant-upload-hint {
    font-size: 12px;
    margin: 2px 0 0;
  }
}

// L4 移动端：面板最小宽与溢出修正（全局样式可命中 portal 内容），
// 工具栏收紧 padding/间距，保证小屏下可用
@media (max-width: 768px) {
  .rte-link-panel,
  .rte-search-panel,
  .rte-table-ops-panel,
  .rte-template-panel {
    min-width: 0;
    max-width: calc(100vw - 32px);
  }

  .rte-toolbar {
    padding: 6px;
    gap: 2px;
  }
}

// L4 动效弱化：尊重系统减少动态偏好，关闭 hover 缩放/过渡
@media (prefers-reduced-motion: reduce) {
  .rte-color-dot,
  .rte-grid-cell,
  .rte-emoji,
  .rte-template-item {
    transition: none;

    &:hover {
      transform: none;
    }
  }
}

</style>
