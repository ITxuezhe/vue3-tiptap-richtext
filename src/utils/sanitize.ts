/**
 * 富文本内容净化（库级通用工具，零外部依赖，纯 DOMParser 实现）。
 *
 * 移植来源：机构端 lantun-agency-admin-new 的 src/utils/richText.ts（sanitizeHtml / sanitizeMediaUrl）
 * 与 src/components/common/RichTextEditor.vue 的 cleanPastedHtml（Word 命名空间清理）。
 *
 * 设计：不维护完整标签白名单，避免误伤源码模式保留的自定义标签与内联样式；
 * 仅移除明确的风险载体（危险标签、事件属性、javascript:/data: URL、危险 CSS）。
 */

/** 这些标签本身即风险载体，直接整节点移除 */
const DANGEROUS_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta',
  'base', 'form', 'input', 'button', 'svg', 'math',
])

/** 需要校验协议的 URL 属性；srcset 无法用单一 URL 规则判断，直接移除 */
const URL_ATTRS = ['href', 'src', 'poster', 'action', 'formaction', 'xlink:href']

/** 已知可导致脚本执行的 CSS 写法 */
const DANGEROUS_CSS = /url\s*\(|expression\s*\(|behavior\s*:|-moz-binding/i

/**
 * 校验/清洗媒体或链接 URL：不合法返回 ''。
 * link 额外允许 # 锚点与 mailto:；图片/视频等媒体资源只接受 http(s) 或相对路径。
 * 相对路径同时放行 /、./、../ 三种写法，其余协议（data:/javascript: 等）一律拒绝。
 */
export function sanitizeMediaUrl(url: string, kind?: 'media' | 'link'): string {
  const kindOf = kind ?? 'media'
  const value = url.trim()
  if (!value) return ''

  const lower = value.toLowerCase()
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('/')) {
    return value
  }
  if (lower.startsWith('./') || lower.startsWith('../')) {
    return value
  }
  if (kindOf === 'link' && (lower.startsWith('#') || lower.startsWith('mailto:'))) {
    return value
  }
  return ''
}

/** 净化富文本 HTML：移除危险标签/属性/CSS，URL 属性过白名单 */
export function sanitizeHtml(html: string): string {
  if (!html) return ''

  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('*').forEach((el) => {
    if (DANGEROUS_TAGS.has(el.tagName.toLowerCase())) {
      el.remove()
      return
    }

    Array.from(el.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset') {
        el.removeAttribute(attr.name)
        return
      }
      if (URL_ATTRS.includes(name)) {
        // href 按 link 规则放行 # 与 mailto:，其余 URL 属性按 media 规则
        if (!sanitizeMediaUrl(attr.value, name === 'href' ? 'link' : 'media')) {
          el.removeAttribute(attr.name)
        }
        return
      }
      if (name === 'style' && DANGEROUS_CSS.test(attr.value)) {
        el.removeAttribute(attr.name)
      }
    })
  })
  return doc.body.innerHTML
}

/**
 * 清理粘贴内容：去 Word/Excel 命名空间标签与冗余属性（style/class/xmlns），
 * 保留 p/h1-h6/ul/ol/table 等基础排版结构（在 sanitizeHtml 之前调用）。
 */
export function cleanPastedHtml(html: string): string {
  if (!html) return html
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const drop: Element[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT)
  while (walker.nextNode()) {
    const el = walker.currentNode as Element
    const tag = el.tagName.toLowerCase()
    // 丢弃脚本/样式与 Word/Excel 命名空间标签
    if (
      tag === 'script' ||
      tag === 'style' ||
      tag === 'xml' ||
      tag.startsWith('o:') ||
      tag.startsWith('v:') ||
      tag.startsWith('w:') ||
      tag.startsWith('m:')
    ) {
      drop.push(el)
      continue
    }
    el.removeAttribute('style')
    el.removeAttribute('class')
    el.removeAttribute('xmlns')
  }
  drop.forEach((el) => el.remove())
  return doc.body.innerHTML
}
