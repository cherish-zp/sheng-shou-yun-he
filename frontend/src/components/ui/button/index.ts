import type { VariantProps } from 'class-variance-authority'
import { cva } from 'class-variance-authority'

export { default as Button } from './Button.vue'

/**
 * 按钮变体（四级语义 + 兼容别名）：
 * - primary：主色渐变 + hover 阴影 + 白字（最高频 CTA）
 * - default / outline：白底 + 描边，hover 边框转主色
 * - text：透明底，hover 浅底（原 ghost）
 * - danger：浅红底 + 红字（原 destructive）
 *
 * 全部只消费 ui-tokens.css 的语义变量，不写死色值/时长/缓动。
 */
export const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-(--ui-radius-control) text-sm font-medium transition-[transform,background-color,border-color,box-shadow,color] ease-(--ui-ease) duration-(--ui-dur-micro) hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 disabled:active:translate-y-0 disabled:active:scale-100 outline-none focus-visible:ring-[3px] focus-visible:ring-(--ui-ring) [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          'bg-linear-to-br from-(--ui-primary) to-(--ui-primary-hover) text-white shadow-(--ui-shadow-hover) hover:from-(--ui-primary-hover) hover:to-(--ui-primary-active) hover:shadow-(--ui-shadow-popup)',
        default:
          'bg-(--ui-control-bg) text-(--ui-control-text) border border-(--ui-control-border) shadow-(--ui-shadow-rest) hover:border-(--ui-control-border-hover) hover:shadow-(--ui-shadow-hover)',
        outline:
          'bg-(--ui-control-bg) text-(--ui-control-text) border border-(--ui-control-border) shadow-(--ui-shadow-rest) hover:border-(--ui-control-border-hover) hover:shadow-(--ui-shadow-hover)',
        text: 'bg-transparent text-(--ui-control-text) hover:bg-accent hover:text-accent-foreground',
        danger:
          'bg-[rgb(239_68_68_/_0.10)] text-destructive hover:bg-[rgb(239_68_68_/_0.16)] focus-visible:ring-destructive/20',
        /* 兼容别名：保留既有 variant 名可用，样式与对应新名完全一致 */
        ghost: 'bg-transparent text-(--ui-control-text) hover:bg-accent hover:text-accent-foreground',
        destructive:
          'bg-[rgb(239_68_68_/_0.10)] text-destructive hover:bg-[rgb(239_68_68_/_0.16)] focus-visible:ring-destructive/20',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-(--ui-h) px-4 has-[>svg]:px-3',
        sm: 'h-(--ui-h-sm) gap-1 px-3 has-[>svg]:px-2.5',
        lg: 'h-(--ui-h-lg) px-6 has-[>svg]:px-4',
        icon: 'size-(--ui-h)',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export type ButtonVariants = VariantProps<typeof buttonVariants>
