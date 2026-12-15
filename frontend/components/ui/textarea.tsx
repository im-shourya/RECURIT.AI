import * as React from 'react'

import { cn } from '@/lib/utils'
import { Squircle } from './squircle'
import { FIELD_FILL, FIELD_FRAME, FIELD_STROKE } from './input'

function Textarea({ className, style, ...props }: React.ComponentProps<'textarea'>) {
  return (
    <div className={cn(FIELD_FRAME, className)} style={style}>
      <Squircle cornerRadius={10} cornerSmoothing={1} borderClassName={FIELD_STROKE} className={FIELD_FILL} />
      <textarea
        data-slot="textarea"
        className={cn(
          'relative z-10 w-full resize-none bg-transparent px-3 py-2 text-base outline-none field-sizing-content min-h-16',
          'placeholder:text-muted-foreground',
          'disabled:cursor-not-allowed disabled:opacity-50 md:text-sm'
        )}
        {...props}
      />
    </div>
  )
}

export { Textarea }
