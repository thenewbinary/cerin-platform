import clsx from 'clsx'

import type { BotAvatarFile } from '../../lib/botAvatars'
import type React from 'react'

/**
 * One bot avatar character. `looping` bobs it gently, for an agent with a running turn: in the
 * sidebar that motion is the only sign a Bot works. Reduce motion keeps it still.
 */
export function BotAvatarImage({
  file,
  looping = false,
  className,
  style,
}: {
  file: BotAvatarFile
  looping?: boolean
  className?: string
  style?: React.CSSProperties
}) {
  return (
    <img
      src={`/bot-avatars/${file}`}
      alt=""
      draggable={false}
      className={clsx(looping && 't-bot-idle', className)}
      style={style}
    />
  )
}
